import { traceRoundedRect } from "./theme";
import { reverseComplement, translateCodon } from "./geometry";
import { computeCdsRowCodons } from "./sequence-codons";
import type { Feature } from "@pstash/bio-core";
import type { SequenceFrame, SequenceRow } from "./sequence-render-types";

export function drawTranslation(frame: SequenceFrame, layout: SequenceRow) {
  const { ctx, p, width, codonFont, bpToRowX, codonHits } = frame;
  const { row, rowStartBp, rowEndBp, rowLen, rowTop, rm } = layout;
  const m = frame.table.baseMetrics;
  const t = p.theme;

  // 6. Amino Acid Translation Track (hoisted ctx.font + row-wrapped codon support!)
  if (rm.translationLaneCount > 0) {
    ctx.font = codonFont;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const drawCodonBox = (
      startBp: number,
      codonStr: string,
      laneIndex: number,
      codonIndex: number,
      reverse: boolean,
      precomputedAa?: ReturnType<typeof translateCodon>,
      feature?: Feature
    ) => {
      const rawC0 = startBp - rowStartBp;
      const rawC2 = rawC0 + 2;
      if (rawC2 < 0 || rawC0 >= rowLen) return;
      const c0 = Math.max(0, rawC0);
      const c2 = Math.min(rowLen - 1, rawC2);
      const basesInThisRow = c2 - c0 + 1;

      const x1 = bpToRowX(c0) + 0.5;
      const x2 = bpToRowX(c2) + m.charWidth - 0.5;
      const boxW = Math.max(m.charWidth, x2 - x1);
      const y = rowTop + rm.translationY + laneIndex * rm.translationLaneH;
      const h = rm.translationLaneH - 2;

      const aa =
        precomputedAa ?? translateCodon(reverse ? reverseComplement(codonStr) : codonStr);
      const bg = aa.isStart
        ? t.codonStartBg
        : aa.isStop
          ? t.codonStopBg
          : codonIndex % 2 === 0
            ? t.codonBgEven
            : t.codonBgOdd;
      const fg = aa.isStart
        ? t.codonStartText
        : aa.isStop
          ? t.codonStopText
          : t.codonText;

      traceRoundedRect(ctx, x1, y, boxW, h, 3);
      ctx.fillStyle = bg;
      ctx.fill();

      const codonStart = Math.max(0, startBp);
      const codonEnd = Math.min(p.seqLength, startBp + 3);
      if (codonEnd > codonStart) {
        codonHits.push({
          id: `codon-${laneIndex}-${codonStart}`,
          x: x1,
          y,
          width: boxW,
          height: h,
          data: {
            startBp: codonStart,
            endBp: codonEnd,
            phase: ((codonStart % 3) + 3) % 3,
            laneIndex,
            ...(feature ? { feature } : {}),
          },
        });
      }

      // Render AA glyph on whichever row holds >= 2 bases of the codon (no duplicates, no missing wrapped codons!)
      if (basesInThisRow >= 2) {
        ctx.fillStyle = fg;
        const text =
          p.tracks.aminoAcidFormat === "3-letter" && basesInThisRow === 3
            ? aa.three
            : aa.one;
        ctx.fillText(text, x1 + boxW / 2, y + h / 2 + 0.5);
      }
    };

    if (p.tracks.translation === "cds") {
      const rowCodons = computeCdsRowCodons(
        p.cdsIntervals,
        p.seq,
        p.seqLength,
        rowStartBp,
        rowEndBp,
      );
      for (const c of rowCodons) {
        drawCodonBox(c.startBp, c.codonStr, 0, c.codonIndex, c.reverse, c.aminoAcid, c.feature);
      }
    } else {
      const frames =
        p.tracks.translation === "frames_6"
          ? [
              { offset: 0, rev: false, label: "+1" },
              { offset: 1, rev: false, label: "+2" },
              { offset: 2, rev: false, label: "+3" },
              { offset: 0, rev: true, label: "-1" },
              { offset: 1, rev: true, label: "-2" },
              { offset: 2, rev: true, label: "-3" },
            ]
          : [
              { offset: 0, rev: false, label: "+1" },
              { offset: 1, rev: false, label: "+2" },
              { offset: 2, rev: false, label: "+3" },
            ];

      frames.forEach((fr, laneIdx) => {
        ctx.font = `500 10.5px ${t.fontMono}`;
        ctx.fillStyle = t.textMuted;
        ctx.textAlign = "right";
        ctx.fillText(
          fr.label,
          m.gutterWidth - 16,
          rowTop + rm.translationY + laneIdx * rm.translationLaneH + rm.translationLaneH / 2
        );

        ctx.font = codonFont;
        ctx.textAlign = "center";
        // For reverse strand frames (-1/-2/-3), anchor codons 5'->3' from seqLength backwards!
        const phase = fr.rev
          ? (((p.seqLength - fr.offset) % 3) + 3) % 3
          : fr.offset;
        const firstMod = (rowStartBp - phase) % 3;
        const alignedStart =
          firstMod === 0 ? rowStartBp : rowStartBp + (3 - ((firstMod + 3) % 3));
        const loopStart =
          alignedStart - 3 >= phase && alignedStart > rowStartBp
            ? alignedStart - 3
            : alignedStart;
        for (let bp = loopStart; bp + 3 <= p.seqLength && bp < rowEndBp; bp += 3) {
          if (bp + 3 <= rowStartBp) continue;
          const idx = fr.rev
            ? Math.floor((p.seqLength - fr.offset - (bp + 3)) / 3)
            : Math.floor((bp - phase) / 3);
          drawCodonBox(bp, p.seq.slice(bp, bp + 3), laneIdx, idx, fr.rev);
        }
        if (
          p.construct.topology === "circular" &&
          phase > 0 &&
          p.seqLength >= 3
        ) {
          const tailBases = 3 - phase;
          const originStart = p.seqLength - tailBases;
          const crossCodon = p.seq.slice(originStart) + p.seq.slice(0, phase);
          if (crossCodon.length === 3) {
            if (rowEndBp === p.seqLength && tailBases >= 2) {
              drawCodonBox(originStart, crossCodon, laneIdx, 0, fr.rev);
            } else if (rowStartBp === 0 && phase >= 2) {
              drawCodonBox(-tailBases, crossCodon, laneIdx, 0, fr.rev);
            }
          }
        }
      });
    }
  }
}

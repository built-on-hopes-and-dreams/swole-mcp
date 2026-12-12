import {
  isMuscleSlug,
  type MuscleSlug,
} from "@swole-gpt/domain/muscles";
import frontXml from "../../../assets/body/muscles-front.svg";
import backXml from "../../../assets/body/muscles-back.svg";

export type MuscleSvgOverlay = {
  viewBox: string;
  paths: { slug: MuscleSlug; d: string }[];
};

function parseMuscleSvg(xml: string): MuscleSvgOverlay {
  const viewBox = xml.match(/viewBox="([^"]+)"/)?.[1];
  if (viewBox == null) {
    throw new Error("muscle svg missing viewBox");
  }
  const paths: { slug: MuscleSlug; d: string }[] = [];
  const pattern = /<path id="([^"]+)" d="([^"]+)"\/>/g;
  let match: RegExpExecArray | null = pattern.exec(xml);
  while (match != null) {
    const id = match[1]!;
    const d = match[2]!;
    if (isMuscleSlug(id)) {
      paths.push({ slug: id, d });
    }
    match = pattern.exec(xml);
  }
  return { viewBox, paths };
}

export const FRONT_OVERLAY = parseMuscleSvg(frontXml);
export const BACK_OVERLAY = parseMuscleSvg(backXml);

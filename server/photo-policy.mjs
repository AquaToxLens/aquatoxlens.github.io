/** 사진과 도해를 분리합니다. JPEG/PNG라는 파일 형식만으로 실사라고 판단하지 않습니다. */
export function photoKind({
  title = "",
  description = "",
  categories = [],
} = {}) {
  const evidence = [title, description, ...categories].join(" ");
  if (
    /\bnot (?:an? )?(?:actual |real )?(?:photo|photograph)\b|사진 아님/i.test(
      evidence,
    )
  )
    return {
      image_kind: "unknown",
      image_kind_evidence:
        "사진이 아니라는 메타데이터가 있어 표시를 보류합니다.",
    };
  if (
    /\billustration\b|\blithograph\b|\bengraving\b|\bdrawing\b|\bdiagram\b|삽화|도해|일러스트/i.test(
      evidence,
    )
  )
    return {
      image_kind: "illustration",
      image_kind_evidence: evidence.slice(0, 600),
    };
  if (
    /\bphotographs?\b|\bphotography\b|\bphotos?\b|실사|사진|写真/i.test(
      evidence,
    )
  )
    return {
      image_kind: "photograph",
      image_kind_evidence: evidence.slice(0, 600),
    };
  return {
    image_kind: "unknown",
    image_kind_evidence: "사진 여부를 확인할 메타데이터가 없습니다.",
  };
}

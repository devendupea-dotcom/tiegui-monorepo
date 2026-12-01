import {
  ESTIMATE_LINE_DESCRIPTION_MAX,
  ESTIMATE_MAX_LINES,
} from "@/lib/estimates";

export function buildJobScopeEstimateItems(scope: string) {
  const sentences = new Intl.Segmenter(undefined, { granularity: "sentence" });
  const tasks = scope.split(/\r?\n/).flatMap((line) => {
    const text = line.trim().replace(/^(?:[-*•]|\d+[.)])\s+/, "");
    return Array.from(sentences.segment(text), ({ segment }) =>
      segment.trim(),
    ).filter(Boolean);
  });
  if (tasks.length > ESTIMATE_MAX_LINES) {
    const remainder = tasks.splice(ESTIMATE_MAX_LINES - 1);
    tasks.push(remainder.join("\n"));
  }
  return tasks.map((task, sortOrder) => {
    const long = task.length > ESTIMATE_LINE_DESCRIPTION_MAX;
    return {
      type: "CUSTOM_MATERIAL" as const,
      sortOrder,
      name: long
        ? `${task.slice(0, ESTIMATE_LINE_DESCRIPTION_MAX - 1).trimEnd()}…`
        : task,
      description: long ? task : null,
      quantity: 1,
      unitPrice: 0,
      total: 0,
    };
  });
}

/**
 * Pulls JSON objects out of model output that may hold reasoning, markdown
 * fences, chatter or several objects. Free models are inconsistent about
 * "return JSON only", so the grader reads leniently and validates strictly.
 */

/** Removes <think>…</think> blocks (and an unclosed one at the start) that some reasoning models put in the answer. */
export function stripReasoning(text: string): string {
  let out = text.replace(/<think>[\s\S]*?<\/think>/gi, " ");
  const open = out.search(/<think>/i);
  if (open !== -1) out = out.slice(0, open);
  return out;
}

/** Index of the `}` that closes the `{` at `start`, skipping braces inside strings; -1 if none. */
function matchingBrace(text: string, start: number): number {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Every `{…}` span that parses as a JSON object, in order of appearance. */
export function extractJsonCandidates(text: string): unknown[] {
  const found: unknown[] = [];
  let i = text.indexOf("{");
  while (i !== -1) {
    const end = matchingBrace(text, i);
    if (end === -1) break;
    let parsed: unknown = undefined;
    try {
      parsed = JSON.parse(text.slice(i, end + 1));
    } catch {
      parsed = undefined;
    }
    if (parsed !== undefined && typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      found.push(parsed);
      i = text.indexOf("{", end + 1);
    } else {
      // Not valid JSON as a whole: look for an object inside it.
      i = text.indexOf("{", i + 1);
    }
  }
  return found;
}

/**
 * The JSON object a model meant as its answer: the last one that passes
 * `accept`, else the last one found, else null.
 */
export function extractJson(text: string, accept?: (json: unknown) => boolean): unknown | null {
  const candidates = extractJsonCandidates(stripReasoning(text));
  if (candidates.length === 0) {
    // A reply that is only reasoning: try the reasoning text too, as a last resort.
    const all = extractJsonCandidates(text);
    if (all.length === 0) return null;
    return pick(all, accept);
  }
  return pick(candidates, accept);
}

function pick(candidates: unknown[], accept?: (json: unknown) => boolean): unknown {
  if (accept) {
    for (let i = candidates.length - 1; i >= 0; i--) {
      if (accept(candidates[i])) return candidates[i];
    }
  }
  return candidates[candidates.length - 1];
}

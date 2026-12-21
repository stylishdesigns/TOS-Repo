// ----------------------------------------------------------------------------
// aiClient.ts: the one Vertex AI client for the whole server, plus the shared
// essay block machinery (split + validate) that both the question generator
// and the library's AI essay seeding use. Moved out of server.ts in batch 276
// so route modules can reach it without importing the server entry.
// ----------------------------------------------------------------------------
import { parseEssayBlock } from '../utils/essay';

export const AI_MODEL = "gemini-3.8-flash";

// DO NOT CHANGE: this app must call Vertex AI (Gemini Enterprise Agent Platform) using the
// EXCELLENT_API_KEY secret so usage bills to the Google Cloud project. Never switch to the
// plain Gemini Developer API. Never read GEMINI_API_KEY; AI Studio injects it and it bills AI Studio.
export async function getAiClient() {
  const { GoogleGenAI } = await import("@google/genai");
  const apiKey = process.env.EXCELLENT_API_KEY;
  if (!apiKey) {
    throw Object.assign(new Error("EXCELLENT_API_KEY secret is not set"), { status: 400 });
  }
  console.log("AI backend: Vertex (enterprise) via EXCELLENT_API_KEY");
  const ai = new GoogleGenAI({
    enterprise: true,
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
  if (!ai.vertexai) {
    throw new Error("AI client is not on Vertex. Refusing to run.");
  }
  return ai;
}

const ROMAN_NUMERALS = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];

function has4WordRepetition(text: string): boolean {
  const words = text.toLowerCase().replace(/[^\w\s]/g, ' ').split(/\s+/).filter(Boolean);
  if (words.length < 4) return false;
  const counts: Record<string, number> = {};
  for (let i = 0; i <= words.length - 4; i++) {
    const seq = `${words[i]} ${words[i+1]} ${words[i+2]} ${words[i+3]}`;
    counts[seq] = (counts[seq] || 0) + 1;
    if (counts[seq] >= 4) return true;
  }
  return false;
}

function containsForbiddenPhrase(text: string): boolean {
  const lower = text.toLowerCase();
  if (lower.includes("without any other text")) return true;
  if (lower.includes("done safely")) return true;
  if (lower.includes("here are the")) return true;
  if (/Total:\s*\d+\s*marks?/i.test(text)) return true;
  return false;
}

export function parseMCQFromText(rawText: string): any[] {
  const questions: any[] = [];
  const blocks = rawText.split(/(?=(?:^|\n)\s*(?:(?:Question\s*\d+|\d+)[.:)]))/i).filter(b => b.trim());

  for (const block of blocks) {
    const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.length < 3) continue;

    const qLine = lines[0].replace(/^(?:Question\s*\d+|\d+)[.:)]\s*/i, '').trim();
    const options: string[] = [];
    let correctLetter = '';
    let explanation = '';

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      const optMatch = line.match(/^([A-D])[.:)]\s*(.*)/i);
      const ansMatch = line.match(/^(?:Answer|Correct Answer):\s*([A-D]|.+)/i);
      const expMatch = line.match(/^(?:Explanation):\s*(.*)/i);

      if (optMatch) {
        options.push(optMatch[2].trim());
      } else if (ansMatch) {
        correctLetter = ansMatch[1].trim();
      } else if (expMatch) {
        explanation = expMatch[1].trim();
      }
    }

    if (options.length >= 2) {
      let cleanCorrect = options[0];
      const letterIdx = ['a', 'b', 'c', 'd'].indexOf(correctLetter.toLowerCase());
      if (letterIdx !== -1 && options[letterIdx]) {
        cleanCorrect = options[letterIdx];
      } else if (correctLetter) {
        cleanCorrect = correctLetter;
      }

      questions.push({
        type: 'MCQ',
        question: qLine,
        options,
        correctAnswer: cleanCorrect,
        explanation: explanation || 'Refer to the textbook syllabus for the detailed solution.',
        difficulty: 'Medium'
      });
    }
  }

  return questions;
}

export function splitEssayBlocks(rawText: string): string[] {
  let cleanText = rawText;
  // Drop any leading text before the first question marker
  const firstQMatch = cleanText.search(/(?:^|\n)\s*(?:(?:Question\s*\d+|\d+)[.:)])/i);
  if (firstQMatch !== -1) {
    cleanText = cleanText.slice(firstQMatch).trim();
  }

  const rawBlocks = cleanText.split(/^\s*###\s*$/m);
  const result: string[] = [];

  for (let block of rawBlocks) {
    let lines = block.split('\n').map(l => l.trimEnd());

    const firstQIdx = lines.findIndex(l => /^(?:(?:Question\s*\d+|\d+)[.:)])/i.test(l.trim()));
    if (firstQIdx > 0) {
      lines = lines.slice(firstQIdx);
    }

    while (lines.length > 0) {
      const lastLine = lines[lines.length - 1].trim();
      if (!lastLine || /^(?:Here are|These are|I hope|Let me know|Hope this|Feel free)/i.test(lastLine)) {
        lines.pop();
      } else {
        break;
      }
    }

    const trimmedBlock = lines.join('\n').trim();
    if (trimmedBlock) {
      result.push(trimmedBlock);
    }
  }

  return result;
}

export function validateEssayBlock(rawBlock: string): { valid: boolean; reason?: string } {
  const lines = rawBlock.split('\n').map(l => l.trim()).filter(Boolean);
  const structure = parseEssayBlock(lines);

  // If parts exist, silently clear the stem answer instead of rejecting
  if (structure.parts.length > 0 && structure.stemAnswer) {
    structure.stemAnswer = '';
  }

  // 1. fewer than 2 parts
  if (structure.parts.length < 2) {
    return { valid: false, reason: `fewer than 2 parts (found ${structure.parts.length})` };
  }

  // 2. part labels are not a, b, c in order, or sub-point labels are not i, ii, iii in order
  for (let pIdx = 0; pIdx < structure.parts.length; pIdx++) {
    const part = structure.parts[pIdx];
    const expectedPartLabel = String.fromCharCode(97 + pIdx);
    if (part.label.toLowerCase() !== expectedPartLabel) {
      return { valid: false, reason: `part label out of order: expected "${expectedPartLabel}", got "${part.label}"` };
    }

    if (part.subParts && part.subParts.length > 0) {
      for (let spIdx = 0; spIdx < part.subParts.length; spIdx++) {
        const sp = part.subParts[spIdx];
        const expectedSubLabel = ROMAN_NUMERALS[spIdx];
        if (sp.label.toLowerCase() !== expectedSubLabel) {
          return { valid: false, reason: `sub-point label out of order: expected "${expectedSubLabel}", got "${sp.label}"` };
        }
      }
    }
  }

  // Collect all text fields to validate
  const allTextFields: string[] = [];
  if (structure.stem) allTextFields.push(structure.stem);
  if (structure.stemAnswer) allTextFields.push(structure.stemAnswer);

  for (const part of structure.parts) {
    if (part.subParts && part.subParts.length > 0) {
      if (part.text) allTextFields.push(part.text);
      for (const sp of part.subParts) {
        if ((sp.text || '').trim().length < 8) {
          return { valid: false, reason: `sub-point question text under 8 characters: "${sp.text}"` };
        }
        if (!(sp.answer || '').trim()) {
          return { valid: false, reason: `sub-point answer is empty for part ${part.label} (${sp.label})` };
        }
        allTextFields.push(sp.text, sp.answer);
      }
    } else {
      if ((part.text || '').trim().length < 8) {
        return { valid: false, reason: `part question text under 8 characters: "${part.text}"` };
      }
      if (!(part.answer || '').trim()) {
        return { valid: false, reason: `part answer is empty for part ${part.label}` };
      }
      allTextFields.push(part.text, part.answer);
    }
  }

  for (const field of allTextFields) {
    if (field.length > 1500) {
      return { valid: false, reason: `text field exceeds 1500 characters (length: ${field.length})` };
    }
    if (has4WordRepetition(field)) {
      return { valid: false, reason: `repetition loop: 4-word sequence appears 4+ times in field` };
    }
    if (containsForbiddenPhrase(field)) {
      return { valid: false, reason: `field contains forbidden phrase or mark total` };
    }
  }

  return { valid: true };
}

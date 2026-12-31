import { AUTHOR_TEXT_ID_PATTERN } from '@helloao/tools/generation/texts.js';

// The files of an author. They are the ones that the CLI's `import-texts` reads, plus recordings:
//
//   author.json                       who the author is
//   {text}/text.json                  what the text is
//   {text}/{part}.txt                 the plain text of a part
//   {text}/{part}.{audio}.timings.json   when its words are spoken
//   {text}/{part}.{audio}.mp3         a recording of it

export const AUTHOR_PATH = 'author.json';
export const TEXT_METADATA = 'text.json';

/** The IDs are in the names of files. */
export const MAX_TEXT_ID_LENGTH = 64;
/** So that a wrong name can't make a text with millions of parts. */
const PART = '[1-9]\\d{0,3}';

export const isTextId = (id: string) =>
    id.length <= MAX_TEXT_ID_LENGTH && AUTHOR_TEXT_ID_PATTERN.test(id);

export type TextFile =
    | { type: 'metadata'; textId: string }
    | { type: 'part'; textId: string; part: number }
    | {
          type: 'timings' | 'recording';
          textId: string;
          part: number;
          audio: string;
      };

/** Finds out what a file in the folder of a text is. Returns null if its path doesn't say so. */
export function parseTextPath(path: string): TextFile | null {
    const [textId = '', name = '', ...rest] = path.split('/');
    if (!isTextId(textId) || rest.length > 0) {
        return null;
    }
    if (name === TEXT_METADATA) {
        return { type: 'metadata', textId };
    }
    const [, part, audio, extension] =
        new RegExp(
            `^(${PART})(?:\\.([^.]+))?\\.(txt|timings\\.json|mp3)$`
        ).exec(name) ?? [];
    if (part === undefined) {
        return null;
    }
    if (extension === 'txt') {
        return audio === undefined
            ? { type: 'part', textId, part: Number(part) }
            : null;
    }
    return audio !== undefined && isTextId(audio)
        ? {
              type: extension === 'mp3' ? 'recording' : 'timings',
              textId,
              part: Number(part),
              audio,
          }
        : null;
}

export interface TextAudio {
    textId: string;
    part: number;
    audio: string;
}

export const textRecordingPath = ({ textId, part, audio }: TextAudio) =>
    `${textId}/${part}.${audio}.mp3`;
export const textTimingsPath = ({ textId, part, audio }: TextAudio) =>
    `${textId}/${part}.${audio}.timings.json`;

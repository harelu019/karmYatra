import { parseReleaseNotesLines, type ReleaseNoteBlock } from './desktopUpdaterPolicy';

export interface ChangelogEntry {
  version: string;
  date: string | null;
  isUnreleased: boolean;
  blocks: ReleaseNoteBlock[];
}

const SECTION_HEADING = /^##\s+\[?([^\]\s]+)\]?(?:\s*[-–—]\s*(.+))?$/;

/**
 * Parses a Keep-a-Changelog Markdown string into structured entries for in-app viewing,
 * reusing `parseReleaseNotesLines` so formatting matches the desktop update modal.
 */
export function parseChangelog(markdown: string): ChangelogEntry[] {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const entries: ChangelogEntry[] = [];
  let current: { version: string; date: string | null; isUnreleased: boolean; body: string[] } | null = null;

  const flush = () => {
    if (!current) return;
    const rawBody = current.body.join('\n').trim();
    const blocks = rawBody ? parseReleaseNotesLines(rawBody) : [];
    entries.push({
      version: current.version,
      date: current.date,
      isUnreleased: current.isUnreleased,
      blocks,
    });
    current = null;
  };

  for (const line of lines) {
    const match = line.trim().match(SECTION_HEADING);
    if (match && line.startsWith('## ')) {
      flush();
      const label = match[1].trim();
      const isUnreleased = label.toLowerCase() === 'unreleased';
      current = {
        version: isUnreleased ? 'Unreleased' : label.replace(/^v/i, ''),
        date: match[2]?.trim() || null,
        isUnreleased,
        body: [],
      };
      continue;
    }
    if (current) current.body.push(line);
  }
  flush();

  return entries;
}

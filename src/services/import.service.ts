export interface ParsedCardCandidate {
  lineNumber: number;
  front: string;
  back: string;
  notes: string;
  subtopic: string;
  status: 'valid' | 'duplicate' | 'error';
  reason?: string;
}

export interface ImportParseResult {
  items: ParsedCardCandidate[];
  validCount: number;
  duplicateCount: number;
  errorCount: number;
}

function normalizeForDuplicate(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  fields.push(current.trim());
  return fields;
}

function detectDelimiter(sampleLines: string[]): string {
  const joined = sampleLines.slice(0, 5).join('\n');
  if (joined.includes('\t')) return '\t';
  if (joined.includes(';')) return ';';
  if (joined.includes('|')) return '|';
  if (joined.includes('::')) return '::';
  return ',';
}

function isHeaderRow(front: string, back: string): boolean {
  const f = front.trim().toLowerCase();
  const b = back.trim().toLowerCase();
  return (
    ['pergunta', 'frente', 'front', 'question', 'termo'].includes(f) &&
    ['resposta', 'verso', 'back', 'answer', 'definicao', 'definição'].includes(b)
  );
}

export function parseBulkCardsInput(
  rawText: string,
  existingFronts: Set<string>,
): ImportParseResult {
  const trimmed = rawText.replace(/\r\n/g, '\n').trim();
  if (!trimmed) {
    return { items: [], validCount: 0, duplicateCount: 0, errorCount: 0 };
  }

  const seenInBatch = new Set<string>();
  const items: ParsedCardCandidate[] = [];

  // Check if input uses block Q:/A: or P:/R: syntax
  const lines = trimmed.split('\n');
  const hasQaPrefix = lines.some((l) => /^(P|Q|Pergunta|Frente)\s*:/i.test(l.trim()));

  if (hasQaPrefix) {
    let currentFront = '';
    let currentBack = '';
    let currentNotes = '';
    let startLine = 1;

    const flushBlock = () => {
      if (!currentFront && !currentBack) return;
      const front = currentFront.trim();
      const back = currentBack.trim();
      const notes = currentNotes.trim();
      if (!front || !back) {
        items.push({
          lineNumber: startLine,
          front,
          back,
          notes,
          subtopic: '',
          status: 'error',
          reason: !front ? 'Pergunta vazia.' : 'Resposta ausente.',
        });
      } else {
        const key = normalizeForDuplicate(front);
        if (existingFronts.has(key) || seenInBatch.has(key)) {
          items.push({
            lineNumber: startLine,
            front,
            back,
            notes,
            subtopic: '',
            status: 'duplicate',
            reason: seenInBatch.has(key)
              ? 'Duplicado neste lote.'
              : 'Já existe neste baralho.',
          });
        } else {
          seenInBatch.add(key);
          items.push({
            lineNumber: startLine,
            front,
            back,
            notes,
            subtopic: '',
            status: 'valid',
          });
        }
      }
      currentFront = '';
      currentBack = '';
      currentNotes = '';
    };

    lines.forEach((rawLine, idx) => {
      const line = rawLine.trim();
      if (!line) {
        flushBlock();
        return;
      }
      const qMatch = line.match(/^(?:P|Q|Pergunta|Frente)\s*:\s*(.*)$/i);
      const aMatch = line.match(/^(?:R|A|Resposta|Verso)\s*:\s*(.*)$/i);
      const nMatch = line.match(/^(?:N|Nota|Notas|Dica)\s*:\s*(.*)$/i);
      if (qMatch) {
        if (currentFront || currentBack) flushBlock();
        startLine = idx + 1;
        currentFront = qMatch[1] ?? '';
      } else if (aMatch) {
        currentBack = aMatch[1] ?? '';
      } else if (nMatch) {
        currentNotes = nMatch[1] ?? '';
      } else if (currentBack) {
        currentBack += ` ${line}`;
      } else if (currentFront) {
        currentFront += ` ${line}`;
      } else {
        startLine = idx + 1;
        items.push({
          lineNumber: idx + 1,
          front: line,
          back: '',
          notes: '',
          subtopic: '',
          status: 'error',
          reason: 'Linha fora do formato P:/R:.',
        });
      }
    });
    flushBlock();
  } else {
    const nonEmptyLines = lines.filter((l) => l.trim().length > 0);
    const delimiter = detectDelimiter(nonEmptyLines);

    lines.forEach((rawLine, idx) => {
      const line = rawLine.trim();
      if (!line) return;

      let cols: string[];
      if (delimiter === '::') {
        cols = line.split('::').map((c) => c.trim());
      } else {
        cols = parseCsvLine(line, delimiter);
      }

      const front = (cols[0] ?? '').trim();
      const back = (cols[1] ?? '').trim();
      const notes = (cols[2] ?? '').trim();
      const subtopic = (cols[3] ?? '').trim();

      if (idx === 0 && isHeaderRow(front, back)) {
        return;
      }

      if (!front || !back) {
        items.push({
          lineNumber: idx + 1,
          front,
          back,
          notes,
          subtopic,
          status: 'error',
          reason:
            cols.length < 2
              ? `Separador (${delimiter === '\t' ? 'TAB' : delimiter}) não encontrado.`
              : !front
                ? 'Pergunta vazia.'
                : 'Resposta vazia.',
        });
        return;
      }

      const key = normalizeForDuplicate(front);
      if (existingFronts.has(key) || seenInBatch.has(key)) {
        items.push({
          lineNumber: idx + 1,
          front,
          back,
          notes,
          subtopic,
          status: 'duplicate',
          reason: seenInBatch.has(key)
            ? 'Duplicado no mesmo arquivo/texto.'
            : 'Pergunta já cadastrada neste baralho.',
        });
        return;
      }

      seenInBatch.add(key);
      items.push({
        lineNumber: idx + 1,
        front,
        back,
        notes,
        subtopic,
        status: 'valid',
      });
    });
  }

  return {
    items,
    validCount: items.filter((i) => i.status === 'valid').length,
    duplicateCount: items.filter((i) => i.status === 'duplicate').length,
    errorCount: items.filter((i) => i.status === 'error').length,
  };
}

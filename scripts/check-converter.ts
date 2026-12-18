// npm run check:converter: builds a made-up one-page resume as a DOCX (with the
// docx package), converts it to PDF in the converter container, and prints the
// PDF's page count, fonts and text. Then it checks that every line of the
// resume is in the PDF text and nothing else is, that the PDF has one page, and
// that Calibri was laid out with Carlito.
//
// The person and every detail below are made up. Build the image first:
//   docker compose build converter

import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { AlignmentType, Document, LevelFormat, Packer, Paragraph, TextRun } from 'docx';
import { runConverterStep, withWorkDir, WORK_FILES } from '../src/export/converter.ts';

interface Block {
  kind: 'name' | 'contact' | 'heading' | 'line' | 'bullet';
  text: string;
}

const RESUME: readonly Block[] = [
  { kind: 'name', text: 'Sam Placeholder' },
  { kind: 'contact', text: 'Madison, WI · (555) 010-0123 · sam.placeholder@example.com · github.com/sam-placeholder' },
  { kind: 'heading', text: 'Education' },
  { kind: 'line', text: 'Example State University — B.S. Computer Science, Aug 2022 – May 2026' },
  { kind: 'heading', text: 'Experience' },
  { kind: 'line', text: 'Software Engineering Intern, Example Logistics Co. — Jun 2025 – Aug 2025' },
  { kind: 'bullet', text: 'Built a REST endpoint in Go that returns shipment status for 30 regional depots.' },
  { kind: 'bullet', text: 'Cut a slow PostgreSQL report query from 9 seconds to 1.2 seconds by adding two indexes.' },
  { kind: 'bullet', text: 'Wrote integration tests with a team of four and added them to the CI pipeline.' },
  { kind: 'heading', text: 'Projects' },
  { kind: 'line', text: 'Trailhead Tracker — Sep 2025 – Present' },
  { kind: 'bullet', text: 'Built a TypeScript web app that logs hikes and draws them on a map from open data.' },
  { kind: 'bullet', text: 'Stored 2,000 sample routes in PostgreSQL and served them through an Express API.' },
  { kind: 'heading', text: 'Skills' },
  { kind: 'line', text: 'Languages: Go, Java, TypeScript, SQL' },
  { kind: 'line', text: 'Tools: PostgreSQL, Docker, Git, Linux' },
];

function paragraph(block: Block): Paragraph {
  switch (block.kind) {
    case 'name':
      return new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ text: block.text, bold: true, size: 32 })],
      });
    case 'contact':
      return new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120 }, text: block.text });
    case 'heading':
      return new Paragraph({
        spacing: { before: 200, after: 60 },
        children: [new TextRun({ text: block.text, bold: true, size: 24 })],
      });
    case 'line':
      return new Paragraph({ text: block.text });
    case 'bullet':
      return new Paragraph({ text: block.text, numbering: { reference: 'bullets', level: 0 } });
  }
}

function buildDocx(): Promise<Buffer> {
  const doc = new Document({
    creator: 'Callback converter check',
    styles: { default: { document: { run: { font: 'Calibri', size: 22 } } } },
    numbering: {
      config: [
        {
          reference: 'bullets',
          levels: [
            {
              level: 0,
              format: LevelFormat.BULLET,
              text: '•',
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 360, hanging: 240 } } },
            },
          ],
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 12_240, height: 15_840 }, // US Letter, in twips
            margin: { top: 720, right: 720, bottom: 720, left: 720 },
          },
        },
        children: RESUME.map(paragraph),
      },
    ],
  });
  return Packer.toBuffer(doc);
}

/** Unicode NFKC (splits ligatures like "ﬁ"), then every run of whitespace to one space. */
function normalize(text: string): string {
  return text.normalize('NFKC').replace(/\s+/g, ' ').trim();
}

async function main(): Promise<number> {
  const docx = await buildDocx();
  return withWorkDir(async (workDir) => {
    await writeFile(path.join(workDir, WORK_FILES.docx), docx);
    console.log(`check:converter: made-up resume, ${docx.length.toLocaleString('en-US')} bytes of DOCX`);

    const started = performance.now();
    await runConverterStep(workDir, 'docx-to-pdf');
    const seconds = (performance.now() - started) / 1000;
    if (!existsSync(path.join(workDir, WORK_FILES.pdf))) {
      console.log('  conversion:  FAILED (LibreOffice wrote no PDF)');
      return 1;
    }
    console.log(`  conversion:  done in ${seconds.toFixed(1)} s`);

    const info = await runConverterStep(workDir, 'pdf-info');
    const pages = Number(/^Pages:\s+(\d+)/m.exec(info)?.[1] ?? NaN);
    const fonts = await runConverterStep(workDir, 'pdf-fonts');
    const text = await runConverterStep(workDir, 'pdf-text');

    console.log(`  page count:  ${Number.isNaN(pages) ? 'not found' : pages}`);
    console.log('  fonts:');
    for (const line of fonts.trimEnd().split(/\r?\n/)) console.log(`    ${line}`);
    console.log('  text (pdftotext):');
    for (const line of text.trimEnd().split(/\r?\n/)) console.log(`    | ${line}`);

    // Every line must be in the PDF text, and nothing but bullets may be left over.
    let rest = normalize(text);
    const missing: string[] = [];
    for (const block of RESUME) {
      const line = normalize(block.text);
      const at = rest.indexOf(line);
      if (at === -1) missing.push(block.text);
      else rest = `${rest.slice(0, at)} ${rest.slice(at + line.length)}`;
    }
    const leftover = normalize(rest.replace(/•/g, ' '));
    const usesCarlito = /Carlito/.test(fonts);

    const checks: [string, boolean][] = [
      ['one page', pages === 1],
      ['every line is in the PDF', missing.length === 0],
      ['nothing else is in the PDF', leftover === ''],
      ['Calibri laid out with Carlito', usesCarlito],
    ];
    console.log('  checks:');
    for (const [name, ok] of checks) console.log(`    ${ok ? 'pass' : 'FAIL'}  ${name}`);
    for (const line of missing) console.log(`      missing: ${line}`);
    if (leftover) console.log(`      left over: ${leftover.slice(0, 200)}`);
    return checks.every(([, ok]) => ok) ? 0 : 1;
  });
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(`check:converter failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}

/**
 * Demo script: hits the live API and prints a brief in markdown.
 *
 * Usage:
 *   npm run dev   # in another shell
 *   npm run demo
 */
import { writeFileSync } from 'node:fs';

const BASE = process.env.BRIEFREADY_BASE_URL ?? 'http://127.0.0.1:8080';

async function main(): Promise<void> {
  const samples = (await fetch(`${BASE}/api/samples`).then((r) => r.json())) as {
    samples: Array<{ id: string; text: string; domain: string }>;
  };

  for (const s of samples.samples) {
    const body = {
      v: 1 as const,
      domain: s.domain,
      original: s.text,
      replies: [],
      findings: [],
      items: [],
      asked: [],
    };
    const res = await fetch(`${BASE}/api/analyze`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      console.error(`analyze failed for ${s.id}: ${res.status}`);
      continue;
    }
    const analyzed = (await res.json()) as { state: unknown };

    const brief = await fetch(`${BASE}/api/brief`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ state: analyzed.state, format: 'markdown', includeClientMessage: true }),
    });
    const out = (await brief.json()) as { brief: string; clientMessage?: string };
    const file = `demo-${s.id}.md`;
    writeFileSync(file, `# ${s.id}\n\n${out.brief}\n\n## Client message\n\n${out.clientMessage ?? ''}\n`);
    console.log(`wrote ${file}`);
  }
}

void main();

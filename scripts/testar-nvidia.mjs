// Testa a chave da NVIDIA e descobre quais modelos estão funcionando HOJE.
// Uso (na pasta do projeto):  node scripts/testar-nvidia.mjs
import { readFileSync } from 'node:fs';

try {
  for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch {
  console.log('Não achei o .env.local nesta pasta. Rode o comando dentro da pasta do projeto.');
}

const key = process.env.NVIDIA_API_KEY;
if (!key) {
  console.log('✗ NVIDIA_API_KEY não encontrada no .env.local');
  process.exit(1);
}
const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' };

console.log('1) Buscando a lista de modelos da NVIDIA...');
const listRes = await fetch('https://integrate.api.nvidia.com/v1/models', { headers }).catch((e) => ({ ok: false, status: e.message }));
if (!listRes.ok) {
  console.log(`✗ Não consegui a lista (status ${listRes.status}). Se for 401/403, a chave está errada ou expirou.`);
  process.exit(1);
}
const all = (await listRes.json()).data?.map((m) => m.id) ?? [];
console.log(`   ${all.length} modelos na lista.\n`);

const skip = /embed|rerank|guard|safety|reward|parse|ocr|vision|-vl|vl-|clip|paligemma|neva|fuyu|asr|tts|riva|nemoretriever|gliner|detect|segment|retriev|audio|image|video/i;
const want = /nemotron|llama|mistral|mixtral|qwen|gemma|deepseek|kimi|gpt-oss|glm|minimax|phi|granite|instruct/i;
let candidates = all.filter((id) => want.test(id) && !skip.test(id));
if (process.env.NVIDIA_MODEL) candidates = [process.env.NVIDIA_MODEL, ...candidates.filter((i) => i !== process.env.NVIDIA_MODEL)];
candidates = candidates.slice(0, 14);

console.log(`2) Testando ${candidates.length} modelos com uma pergunta curta (cada um leva alguns segundos)...\n`);
const results = [];
for (const model of candidates) {
  const t0 = Date.now();
  try {
    const res = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({
        model,
        max_tokens: 300,
        temperature: 0.1,
        stream: false,
        messages: [{ role: 'user', content: 'Responda SOMENTE com este JSON, sem mais nada: {"ok": true, "materia": "Física"}' }],
        chat_template_kwargs: { enable_thinking: false },
      }),
    });
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    if (!res.ok) {
      console.log(`✗ ${model}  → status ${res.status} (${secs}s)`);
      continue;
    }
    const data = await res.json();
    const msg = data.choices?.[0]?.message ?? {};
    const out = (msg.content || '').trim();
    const gotJson = /\{[\s\S]*"ok"[\s\S]*\}/.test(out);
    const note = !out ? ' (resposta vazia: provavelmente "pensa" demais)' : gotJson ? '' : ' (não devolveu JSON limpo)';
    console.log(`${gotJson ? '✓' : '~'} ${model}  → ${secs}s${note}`);
    if (gotJson) results.push({ model, secs: Number(secs) });
  } catch (e) {
    console.log(`✗ ${model}  → ${e.name === 'TimeoutError' ? 'passou de 30s' : e.message}`);
  }
}

results.sort((a, b) => a.secs - b.secs);
console.log('\n3) Resultado:');
if (results.length === 0) {
  console.log('   Nenhum modelo respondeu direito. Me mande esta tela inteira.');
} else {
  console.log('   Modelos que funcionaram, do mais rápido ao mais lento:');
  for (const r of results.slice(0, 5)) console.log(`   • ${r.model} (${r.secs}s)`);
  console.log(`\n   Para usar o mais rápido, coloque no .env.local:\n   NVIDIA_MODEL=${results[0].model}`);
}
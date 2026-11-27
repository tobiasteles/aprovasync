import "server-only";
import { editalExtractionSchema, type EditalExtraction } from "@/core/edital";
import { env } from "@/lib/env";

/**
 * Modelos da NVIDIA tentados em ordem. O catálogo de build.nvidia.com troca modelos com frequência
 * (um modelo "desativado" responde 404/410): se o primeiro sumir, o código passa para o próximo.
 * NVIDIA_MODEL no .env.local entra na frente da lista, sem precisar mexer no código.
 */
const FALLBACK_MODELS = [
  "nvidia/nemotron-3.5-super-vl-120b-a12b",
  "nvidia/nemotron-3-nano-30b-a3b",
];
const ENDPOINT = "https://integrate.api.nvidia.com/v1/chat/completions";

export class EditalExtractionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EditalExtractionError";
  }
}

const SYSTEM = `Você lê editais de concurso público brasileiros e devolve as informações em JSON.

Responda SOMENTE com um objeto JSON válido, sem texto antes ou depois e sem markdown, neste formato:
{
  "cargo": string | null,
  "orgao": string | null,
  "banca": string | null,
  "vagas": inteiro | null,
  "salario": string | null,            // texto, ex.: "R$ 4.500,00"
  "taxaInscricao": string | null,      // texto
  "dataProva": "YYYY-MM-DD" | null,    // só se o edital deixar claro
  "dataInscricaoFim": "YYYY-MM-DD" | null,
  "resumo": string,                    // 2 a 4 frases em português, com SUAS PALAVRAS, nunca copiando frases do edital
  "materias": [
    {
      "nome": string,                  // como aparece no edital
      "peso": inteiro de 1 a 10,       // baseie no nº de questões/pontos quando o edital informar; senão estime pela ênfase
      "topicos": [string]              // até 12 tópicos-chave, bem curtos
    }
  ]
}
Se um dado não estiver claro no texto, use null em vez de adivinhar.
Se o edital abrange vários cargos ou especialidades, use em "cargo" um título CURTO (até 100 caracteres, ex.: "Vários cargos (EDAS e TDAS)") e,
em "materias", liste os conhecimentos gerais e os conhecimentos específicos comuns a todos os cargos.
Se o texto não trouxer a lista de matérias, devolva "materias": [] em vez de inventar.`;

/** Tira <think>…</think> e cercas ```json, e pega do primeiro "{" ao último "}". */
function extractJson(content: string): unknown {
  const cleaned = content
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```(?:json)?/gi, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

const clip = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};
const isoDate = (v: unknown): string | null =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;

/** Ajusta a resposta do modelo aos limites do schema, em vez de rejeitar tudo por um campo longo demais. */
function sanitizeExtraction(raw: Record<string, unknown>) {
  const materias = (Array.isArray(raw.materias) ? raw.materias : [])
    .map((m) => {
      const o = (m ?? {}) as Record<string, unknown>;
      const nome = clip(o.nome, 80);
      if (!nome) return null;
      const peso =
        typeof o.peso === "number" && Number.isFinite(o.peso)
          ? Math.min(10, Math.max(1, Math.round(o.peso)))
          : 5;
      const topicos = (Array.isArray(o.topicos) ? o.topicos : [])
        .map((t) => clip(t, 120))
        .filter((t): t is string => !!t)
        .slice(0, 25);
      return { nome, peso, topicos };
    })
    .filter(
      (m): m is { nome: string; peso: number; topicos: string[] } => m !== null,
    )
    .slice(0, 40);

  const vagas =
    typeof raw.vagas === "number" &&
    Number.isFinite(raw.vagas) &&
    raw.vagas >= 0
      ? Math.round(raw.vagas)
      : null;

  return {
    cargo: clip(raw.cargo, 140),
    orgao: clip(raw.orgao, 140),
    banca: clip(raw.banca, 80),
    vagas,
    salario: clip(raw.salario, 60),
    taxaInscricao: clip(raw.taxaInscricao, 40),
    dataProva: isoDate(raw.dataProva),
    dataInscricaoFim: isoDate(raw.dataInscricaoFim),
    resumo: clip(raw.resumo, 900) ?? "Resumo não disponível neste edital.",
    materias,
  };
}

export async function extractEditalStructure(
  text: string,
  truncated: boolean,
): Promise<EditalExtraction> {
  const system = truncated
    ? `${SYSTEM}\n\nO texto foi cortado por ser muito longo; baseie-se no que está disponível.`
    : SYSTEM;

  const models = [process.env.NVIDIA_MODEL, ...FALLBACK_MODELS].filter(
    (m): m is string => !!m,
  );
  const messages = [
    { role: "system", content: system },
    { role: "user", content: `Texto extraído do edital em PDF:\n\n${text}` },
  ];

  const call = (model: string, noThinking: boolean) =>
    fetch(ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env("NVIDIA_API_KEY")}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        max_tokens: 6000,
        temperature: 0.1,
        stream: false,
        messages,
        // Modelos "que pensam" gastam o limite de texto raciocinando e não chegam a responder.
        ...(noThinking
          ? { chat_template_kwargs: { enable_thinking: false } }
          : {}),
      }),
      signal: AbortSignal.timeout(55_000), // a rota tem maxDuration de 60s
    });

  let response: Response | null = null;
  let usedModel = "";
  for (const model of models) {
    let res: Response;
    try {
      res = await call(model, true);
      // Alguns modelos não aceitam o parâmetro acima: tenta de novo sem ele.
      if (res.status === 400 || res.status === 422)
        res = await call(model, false);
    } catch (e) {
      if (e instanceof Error && e.name === "TimeoutError") {
        console.error(`[edital] ${model} passou de 55s sem responder`);
        throw new EditalExtractionError(
          "A leitura demorou mais que o limite. Tente de novo; se repetir, use um PDF menor.",
        );
      }
      throw new EditalExtractionError(
        "Não conseguimos conectar ao serviço de leitura agora. Tente de novo em instantes.",
      );
    }
    if (res.status === 404 || res.status === 410) {
      console.error(
        `[edital] modelo indisponível na NVIDIA (${res.status}): ${model}. Tentando o próximo.`,
      );
      continue;
    }
    response = res;
    usedModel = model;
    break;
  }
  if (!response)
    throw new EditalExtractionError(
      "O serviço de leitura de edital está em manutenção. Tente de novo mais tarde.",
    );

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    console.error("[edital] NVIDIA API", response.status, body.slice(0, 500));
    if (response.status === 401 || response.status === 403)
      throw new EditalExtractionError(
        "A chave da NVIDIA foi recusada. Confira a NVIDIA_API_KEY.",
      );
    if (response.status === 429)
      throw new EditalExtractionError(
        "Muitos editais sendo processados agora. Tente de novo em um minuto.",
      );
    throw new EditalExtractionError(
      "Não conseguimos ler este edital agora. Tente de novo em instantes.",
    );
  }

  type Choice = {
    finish_reason?: string;
    message?: {
      content?: string | null;
      reasoning_content?: string | null;
      reasoning?: string | null;
    };
  };
  const data = (await response.json().catch(() => null)) as {
    choices?: Choice[];
    usage?: unknown;
  } | null;
  const choice = data?.choices?.[0];
  // Se o modelo colocou a resposta no campo de raciocínio, aproveita de lá.
  const content =
    choice?.message?.content ||
    choice?.message?.reasoning_content ||
    choice?.message?.reasoning;
  if (!content) {
    console.error(
      "[edital] resposta vazia de",
      usedModel,
      "| finish_reason:",
      choice?.finish_reason,
      "| usage:",
      JSON.stringify(data?.usage),
    );
    throw new EditalExtractionError(
      "Não conseguimos estruturar este edital. Tente preencher manualmente.",
    );
  }

  const json = extractJson(content);
  if (!json || typeof json !== "object") {
    console.error(
      "[edital] resposta sem JSON de",
      usedModel,
      "|",
      content.slice(0, 500),
    );
    throw new EditalExtractionError(
      "Não conseguimos estruturar este edital. Tente preencher manualmente.",
    );
  }

  // Modelos às vezes omitem chaves, passam do limite de tamanho ou erram o tipo: ajusta o que dá.
  const obj = sanitizeExtraction(json as Record<string, unknown>);
  if (obj.materias.length === 0) {
    throw new EditalExtractionError(
      "Não encontramos a lista de matérias (conteúdo programático) neste PDF. Envie o edital completo ou preencha as matérias manualmente.",
    );
  }

  const parsed = editalExtractionSchema.safeParse(obj);
  if (!parsed.success) {
    console.error("[edital] validação falhou", parsed.error.flatten());
    throw new EditalExtractionError(
      "O edital veio em um formato que não reconhecemos bem. Confira os dados antes de continuar.",
    );
  }
  return parsed.data;
}

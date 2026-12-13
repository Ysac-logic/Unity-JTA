// Definição dos dois formulários de onboarding, validação e progresso. Puro (cliente, servidor e testes).
import { isValidCpf, onlyDigits } from "./cpf";
import { GOALS, METHODS } from "./labels";

export type FormKey = "PERSONAL" | "EQUIPMENT";
export type FormStatus = "NOT_STARTED" | "IN_PROGRESS" | "COMPLETED";
export type Answers = Record<string, string | string[]>;

/** img (opcional) substitui a ilustração vetorial por uma foto em /public. */
export type Option = { v: string; l: string; art?: string; img?: string; gif?: string };
export type FieldDef = {
  id: string;
  label: string;
  type: "text" | "tel" | "date" | "number" | "select" | "radio" | "multi" | "textarea" | "cpf" | "cep";
  required?: boolean;
  options?: Option[];
  hint?: string;
  min?: number;
  max?: number;
  unit?: string;
  autoComplete?: string;
  showIf?: { field: string; equals: string } | { minor: true };
  wide?: boolean;
};
export type SectionDef = { title: string; description?: string; minorOnly?: boolean; fields: FieldDef[] };
export type FormDef = { key: FormKey; slug: string; title: string; description: string; version: number; sections: SectionDef[] };

export const NO_PLAN = "Ainda não definido";
const opts = (...l: string[]): Option[] => l.map((x) => ({ v: x, l: x }));
const fromMap = (m: Record<string, string>): Option[] => Object.entries(m).map(([v, l]) => ({ v, l }));
const UF = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(" ");
const YES_NO = opts("Sim", "Não");
const minor = { minor: true } as const;

function personalForm(plans: string[]): FormDef {
  return {
    key: "PERSONAL",
    slug: "dados",
    title: "Dados pessoais e contratuais",
    description: "Identificação, contato, endereço e plano.",
    version: 1,
    sections: [
      {
        title: "Dados pessoais",
        fields: [
          { id: "fullName", label: "Nome completo", type: "text", required: true, autoComplete: "name", wide: true },
          { id: "birthDate", label: "Data de nascimento", type: "date", required: true, autoComplete: "bday" },
          { id: "gender", label: "Sexo", type: "select", required: true, options: opts("Feminino", "Masculino", "Outro", "Prefiro não informar") },
          { id: "occupation", label: "Profissão", type: "text" },
          { id: "goal", label: "Objetivo principal", type: "select", required: true, options: fromMap(GOALS) },
          { id: "goalOther", label: "Qual objetivo?", type: "text", required: true, showIf: { field: "goal", equals: "OUTRO" } },
        ],
      },
      {
        title: "Contato",
        fields: [
          { id: "phone", label: "Telefone / WhatsApp", type: "tel", required: true, autoComplete: "tel", hint: "Com DDD." },
          { id: "emergencyName", label: "Contato de emergência (nome)", type: "text" },
          { id: "emergencyPhone", label: "Contato de emergência (telefone)", type: "tel" },
        ],
      },
      {
        title: "Dados fiscais",
        fields: [
          { id: "cpf", label: "CPF", type: "cpf", required: true },
          { id: "rg", label: "RG", type: "text", max: 20 },
        ],
      },
      {
        title: "Endereço",
        fields: [
          { id: "cep", label: "CEP", type: "cep", required: true, autoComplete: "postal-code" },
          { id: "street", label: "Rua / Avenida", type: "text", required: true, autoComplete: "address-line1", wide: true },
          { id: "number", label: "Número", type: "text", required: true, max: 20 },
          { id: "complement", label: "Complemento", type: "text", autoComplete: "address-line2" },
          { id: "district", label: "Bairro", type: "text", required: true },
          { id: "city", label: "Cidade", type: "text", required: true, autoComplete: "address-level2" },
          { id: "state", label: "Estado", type: "select", required: true, options: opts(...UF) },
        ],
      },
      {
        title: "Plano contratado",
        fields: [
          { id: "plan", label: "Plano", type: "select", required: true, options: opts(...plans, NO_PLAN) },
          { id: "duration", label: "Duração do plano", type: "select", required: true, options: opts("Mensal", "Trimestral", "Semestral", "Anual") },
          { id: "payment", label: "Forma de pagamento preferida", type: "select", options: fromMap({ PIX: METHODS.PIX, CARTAO: METHODS.CARTAO, BOLETO: METHODS.BOLETO }) },
        ],
      },
      {
        title: "Responsável legal",
        description: "Obrigatório para menores de 18 anos.",
        minorOnly: true,
        fields: [
          { id: "guardianName", label: "Nome do responsável", type: "text", required: true, showIf: minor, wide: true },
          { id: "guardianCpf", label: "CPF do responsável", type: "cpf", required: true, showIf: minor },
          { id: "guardianRelation", label: "Parentesco", type: "text", required: true, showIf: minor },
          { id: "guardianPhone", label: "Telefone do responsável", type: "tel", required: true, showIf: minor },
        ],
      },
    ],
  };
}

const eq = (v: string, l: string, art: string, gif?: string): Option => (gif ? { v, l, art, gif } : { v, l, art });
const group = (id: string, title: string, options: Option[]): SectionDef => ({ title, fields: [{ id, label: `Equipamentos para ${title.toLowerCase()}`, type: "multi", options, wide: true }] });

function equipmentForm(): FormDef {
  return {
    key: "EQUIPMENT",
    slug: "equipamentos",
    title: "Equipamentos disponíveis",
    description: "O que você tem à disposição para treinar.",
    version: 1,
    sections: [
      { title: "Local de treino", fields: [{ id: "place", label: "Onde você vai treinar?", type: "multi", required: true, options: opts("Academia", "Casa", "Condomínio", "Ar livre"), wide: true }] },
      group("chest", "Peito", [eq("supino-maquina", "Supino na máquina", "press", "DOoWcnA"), eq("peck-deck", "Peck deck / voador", "peckdeck", "v3xmPAR"), eq("crossover", "Crossover", "crossover", "0CXGHya"), eq("supino-suporte", "Suporte de supino", "benchrack", "EIeI8Vf")]),
      group("back", "Costas", [eq("puxada-alta", "Puxada alta (pulley)", "cable", "eYnzaCm"), eq("remada-baixa", "Remada baixa", "row", "fUBheHs"), eq("remada-maquina", "Remada na máquina", "rowmachine", "7I6LNUG"), eq("barra-fixa", "Barra fixa", "pullup", "lBDjFxJ"), eq("graviton", "Graviton", "graviton", "MaMuGH6")]),
      group("shoulders", "Ombros", [eq("desenvolvimento-maquina", "Desenvolvimento na máquina", "shoulderpress", "67n3r98"), eq("elevacao-maquina", "Elevação lateral na máquina", "lateral", "dRTfGZT")]),
      group("arms", "Braços", [eq("banco-scott", "Banco Scott", "scott", "qOgPVf6"), eq("polia-triceps", "Polia para tríceps", "cable", "3ZflifB"), eq("rosca-maquina", "Rosca na máquina", "curlmachine", "q6y3OhV")]),
      group("quads", "Quadríceps", [eq("leg-press", "Leg press", "legpress", "10Z2DXU"), eq("extensora", "Cadeira extensora", "legmachine", "my33uHU"), eq("smith", "Smith", "rack", "jFtipLl"), eq("hack", "Hack", "hack", "Qa55kX1"), eq("gaiola", "Gaiola de agachamento", "cage", "qXTaZnJ")]),
      group("hamsGlutes", "Posterior e glúteos", [eq("mesa-flexora", "Mesa flexora", "lyingcurl", "17lJ1kr"), eq("cadeira-flexora", "Cadeira flexora", "legmachine", "Zg3XY7P"), eq("gluteo-maquina", "Máquina de glúteos", "glute", "OPqShYN"), eq("abdutora", "Cadeira abdutora", "abductor", "CHpahtl"), eq("adutora", "Cadeira adutora", "adductor", "oHsrypV")]),
      group("calves", "Panturrilha", [eq("panturrilha-pe", "Panturrilha em pé", "calf", "ykUOVze"), eq("panturrilha-sentado", "Panturrilha sentado", "seatedcalf", "bOOdeyc")]),
      group("core", "Abdômen", [eq("abdominal-maquina", "Máquina abdominal", "abmachine", "eXFXCY0"), eq("roda", "Roda abdominal", "wheel"), eq("colchonete", "Colchonete", "mat")]),
      group("cardio", "Cardio", [eq("esteira", "Esteira", "treadmill", "rjiM4L3"), eq("bicicleta", "Bicicleta ergométrica", "bike", "a8VDgLw"), eq("eliptico", "Elíptico", "elliptical", "rjtuP6X"), eq("escada", "Simulador de escada", "stairs", "j9Q5crt"), eq("corda", "Corda de pular", "rope")]),
      group("accessories", "Acessórios", [eq("elastico", "Elásticos", "band"), eq("kettlebell", "Kettlebell", "kettlebell"), eq("trx", "Fita de suspensão (TRX)", "trx"), eq("bola", "Bola suíça", "ball")]),
      {
        title: "Halteres",
        fields: [
          { id: "dumbbells", label: "Você tem halteres?", type: "radio", required: true, options: YES_NO },
          { id: "dumbbellMax", label: "Peso do maior halter", type: "number", unit: "kg", required: true, min: 1, max: 200, showIf: { field: "dumbbells", equals: "Sim" } },
        ],
      },
      {
        title: "Bancos, barras e anilhas",
        fields: [
          { id: "benches", label: "Bancos disponíveis", type: "multi", required: true, options: [eq("banco-reto", "Banco reto", "bench"), eq("banco-inclinado", "Banco inclinado", "incline"), eq("banco-regulavel", "Banco regulável", "incline"), eq("nenhum", "Nenhum", "none")], wide: true },
          { id: "bars", label: "Barras disponíveis", type: "multi", required: true, options: [eq("barra-reta", "Barra reta", "barbell"), eq("barra-w", "Barra W", "ezbar"), eq("barra-h", "Barra H / hexagonal", "hexbar"), eq("nenhum", "Nenhuma", "none")], wide: true },
          { id: "plates", label: "Você tem anilhas?", type: "radio", required: true, options: YES_NO },
          { id: "platesTotal", label: "Peso total aproximado em anilhas", type: "number", unit: "kg", required: true, min: 1, max: 2000, showIf: { field: "plates", equals: "Sim" } },
        ],
      },
      {
        title: "Outro",
        fields: [
          { id: "hasOther", label: "Possui algum equipamento que não está na lista?", type: "radio", required: true, options: YES_NO },
          { id: "other", label: "Quais outros equipamentos?", type: "textarea", required: true, showIf: { field: "hasOther", equals: "Sim" }, wide: true },
        ],
      },
      {
        title: "Informações adicionais",
        fields: [
          { id: "daysPerWeek", label: "Quantos dias por semana pode treinar?", type: "number", required: true, min: 1, max: 7 },
          { id: "minutes", label: "Tempo disponível por treino", type: "number", unit: "min", min: 10, max: 300 },
          { id: "notes", label: "Algo mais sobre o seu espaço ou rotina de treino?", type: "textarea", wide: true },
        ],
      },
    ],
  };
}

export const FORM_KEYS: FormKey[] = ["PERSONAL", "EQUIPMENT"];
export const getForm = (key: FormKey, plans: string[] = []) => (key === "PERSONAL" ? personalForm(plans) : equipmentForm());
export const formKeyFromSlug = (slug: string): FormKey | null => (slug === "dados" ? "PERSONAL" : slug === "equipamentos" ? "EQUIPMENT" : null);

export const FORM_STATUS: Record<FormStatus, string> = { NOT_STARTED: "Não iniciado", IN_PROGRESS: "Em preenchimento", COMPLETED: "Concluído" };

export function ageFrom(birth: string, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birth)) return null;
  const [y, m, d] = birth.split("-").map(Number);
  let age = now.getUTCFullYear() - y;
  if (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d)) age--;
  return age;
}

export const isMinor = (a: Answers) => {
  const age = ageFrom(String(a.birthDate ?? ""));
  return age != null && age >= 0 && age < 18;
};

export function isVisible(f: FieldDef, a: Answers) {
  if (!f.showIf) return true;
  return "minor" in f.showIf ? isMinor(a) : a[f.showIf.field] === f.showIf.equals;
}

const allFields = (def: FormDef) => def.sections.flatMap((s) => s.fields);

/** Mantém apenas campos conhecidos, com tipos e tamanhos limitados. Nunca confia no cliente. */
export function sanitize(def: FormDef, raw: unknown): Answers {
  const src = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: Answers = {};
  for (const f of allFields(def)) {
    const v = src[f.id];
    if (f.type === "multi") {
      if (!Array.isArray(v)) continue;
      const allowed = new Set(f.options!.map((o) => o.v));
      let list = [...new Set(v.filter((x): x is string => typeof x === "string" && allowed.has(x)))];
      if (list.includes("nenhum")) list = ["nenhum"];
      if (list.length) out[f.id] = list;
      continue;
    }
    if (typeof v !== "string") continue;
    const s = v.trim().slice(0, f.type === "textarea" ? 2000 : (f.type === "text" && f.max) || 160);
    if (!s) continue;
    if (f.options && !f.options.some((o) => o.v === s)) continue;
    out[f.id] = s;
  }
  return out;
}

export function fieldError(f: FieldDef, a: Answers): string | null {
  const v = a[f.id];
  if (v == null || v.length === 0) return f.required ? (f.type === "multi" ? "Selecione pelo menos uma opção." : "Campo obrigatório.") : null;
  if (Array.isArray(v)) return null;
  if (f.type === "cpf") return isValidCpf(v) ? null : "CPF inválido.";
  if (f.type === "cep") return onlyDigits(v).length === 8 ? null : "O CEP precisa ter 8 dígitos.";
  if (f.type === "tel") {
    const n = onlyDigits(v).length;
    return n >= 10 && n <= 13 ? null : "Informe o telefone com DDD.";
  }
  if (f.type === "date") {
    const d = new Date(`${v}T12:00:00Z`);
    const ok = /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(d.getTime()) && d.toISOString().startsWith(v) && v >= "1900-01-01" && d.getTime() <= Date.now();
    return ok ? null : "Informe uma data válida.";
  }
  if (f.type === "number") {
    const n = Number(v.replace(",", "."));
    return Number.isFinite(n) && n >= (f.min ?? 0) && n <= (f.max ?? 1e9) ? null : `Informe um número entre ${f.min ?? 0} e ${f.max}.`;
  }
  return null;
}

export function validate(def: FormDef, a: Answers) {
  const errors: Record<string, string> = {};
  for (const f of allFields(def)) {
    if (!isVisible(f, a)) continue;
    const e = fieldError(f, a);
    if (e) errors[f.id] = e;
  }
  return errors;
}

export function stripHidden(def: FormDef, a: Answers): Answers {
  const visible = new Set(allFields(def).filter((f) => isVisible(f, a)).map((f) => f.id));
  return Object.fromEntries(Object.entries(a).filter(([k]) => visible.has(k)));
}

/** Percentual do formulário em rascunho; só chega a 100 quando concluído. */
export function draftProgress(def: FormDef, a: Answers) {
  const required = allFields(def).filter((f) => f.required && isVisible(f, a));
  const done = required.filter((f) => !fieldError(f, a)).length;
  return required.length ? Math.min(95, Math.round((done / required.length) * 100)) : 0;
}

export function summarize(forms: { formKey: string; status: string; progress: number }[]) {
  const list = FORM_KEYS.map((k) => forms.find((f) => f.formKey === k));
  const progress = Math.round(list.reduce((s, f) => s + (f ? (f.status === "COMPLETED" ? 100 : f.progress) : 0), 0) / FORM_KEYS.length);
  const status: FormStatus = list.every((f) => f?.status === "COMPLETED") ? "COMPLETED" : list.some(Boolean) ? "IN_PROGRESS" : "NOT_STARTED";
  return { status, progress };
}

export const formStatus = (forms: { formKey: string; status: string }[], key: FormKey): FormStatus => (forms.find((f) => f.formKey === key)?.status as FormStatus) ?? "NOT_STARTED";

export function parseAnswers(json: string | null | undefined): Answers {
  try {
    const v = JSON.parse(json || "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

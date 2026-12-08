// Types of the committed data files and a loader.

export interface MbbPoint {
  budget: number;
  quality: number;
  ci_low: number;
  ci_high: number;
  n: number;
}

export interface MbbDoc {
  protocol: string;
  task: string;
  quality_metric: string;
  budget_unit: string;
  runs: { method: string; points: MbbPoint[] }[];
  environment: Record<string, unknown>;
  generated_by: string;
}

export interface NegativeRow {
  input: string;
  bytes: number;
  zlib_bytes: number;
  zlib_ratio: number;
  found: boolean;
  message: string;
  best_verified_program_bytes: number | null;
  widths_tried: number;
  seconds: number;
}

export interface DetailsDoc {
  generated_by: string;
  cases: number;
  exact_recoveries: number;
  recovery_by_group: Record<string, { n: number; exact: number }>;
  median_program_bytes: number | null;
  median_true_program_bytes: number;
  median_data_bytes: number;
  median_zlib_bytes: number;
  median_lzma_bytes: number;
  programs_not_larger_than_truth: number;
  same_construction_width_and_rule_as_generator: number;
  median_seconds_per_find: number;
  max_seconds_per_find: number;
  negatives: NegativeRow[];
  false_claims_on_negatives: number;
}

export interface AutomatonVector {
  construction: "second-order" | "feistel";
  radius: number;
  rules: number[];
  width: number;
  steps: number;
  seed_hex: string;
  output_hex: string;
}

export interface VectorsDoc {
  version: number;
  automata: AutomatonVector[];
  search: {
    name: string;
    data_hex: string;
    found: boolean;
    construction: string | null;
    width: number | null;
  }[];
  signatures: { name: string; rule: number; steps: number; final_hex: string; pattern_sha256: string }[];
  demo: { rule: number; width: number; steps: number; seed: number; seed_hex: string };
}

export async function loadJson<T>(path: string): Promise<T> {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

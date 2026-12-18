import { createAdminClient } from "@/app/lib/supabase/admin";
import type { FaqRecord } from "@/app/lib/utility/types";

type FaqRow = {
  id: string;
  question: string;
  answer: string;
  sort_order: number;
  hidden: boolean;
  show_copy: boolean;
};

const FAQ_COLUMNS = "id, question, answer, sort_order, hidden, show_copy";

function mapFaq(row: FaqRow): FaqRecord {
  return {
    id: row.id,
    question: row.question ?? "",
    answer: row.answer ?? "",
    sortOrder: row.sort_order ?? 0,
    hidden: Boolean(row.hidden),
    showCopy: Boolean(row.show_copy),
  };
}

async function loadFaqRows(includeHidden: boolean): Promise<FaqRecord[]> {
  const supabase = createAdminClient();
  let query = supabase.from("faq_items").select(FAQ_COLUMNS).order("sort_order").order("id");
  if (!includeHidden) {
    query = query.eq("hidden", false);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as FaqRow[]).map(mapFaq);
}

export function loadAdminFaqItems(): Promise<FaqRecord[]> {
  return loadFaqRows(true);
}

export function loadPublicFaqItems(): Promise<FaqRecord[]> {
  return loadFaqRows(false);
}

export async function saveFaqItem(input: {
  id?: string;
  question: string;
  answer: string;
  hidden?: boolean;
  showCopy?: boolean;
}): Promise<{ id: string; items: FaqRecord[] }> {
  const supabase = createAdminClient();
  const id = input.id ?? crypto.randomUUID();
  let sortOrder = 0;

  if (!input.id) {
    const existing = await loadAdminFaqItems();
    sortOrder = existing.reduce((max, item) => Math.max(max, item.sortOrder), -1) + 1;
  } else {
    const { data, error } = await supabase
      .from("faq_items")
      .select("sort_order")
      .eq("id", id)
      .maybeSingle();
    if (error) {
      throw new Error(error.message);
    }
    if (!data) {
      throw new Error("Jautājums nav atrasts.");
    }
    sortOrder = data.sort_order ?? 0;
  }

  const { error } = await supabase.from("faq_items").upsert(
    {
      id,
      question: input.question.trim(),
      answer: input.answer.trim(),
      sort_order: sortOrder,
      hidden: input.hidden ?? false,
      show_copy: input.showCopy ?? false,
    },
    { onConflict: "id" },
  );

  if (error) {
    throw new Error(error.message);
  }

  return { id, items: await loadAdminFaqItems() };
}

export async function setFaqHidden(id: string, hidden: boolean): Promise<FaqRecord[]> {
  const supabase = createAdminClient();
  const { error } = await supabase.from("faq_items").update({ hidden }).eq("id", id);
  if (error) {
    throw new Error(error.message);
  }

  return loadAdminFaqItems();
}

export async function moveFaqItem(id: string, direction: "up" | "down"): Promise<FaqRecord[]> {
  const items = await loadAdminFaqItems();
  const index = items.findIndex((item) => item.id === id);
  const target = direction === "up" ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= items.length) {
    return items;
  }

  const next = [...items];
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item);

  const supabase = createAdminClient();
  const updates = next.map((row, sortOrder) =>
    supabase.from("faq_items").update({ sort_order: sortOrder }).eq("id", row.id),
  );
  const results = await Promise.all(updates);
  const failed = results.find((result) => result.error);
  if (failed?.error) {
    throw new Error(failed.error.message);
  }

  return next.map((row, sortOrder) => ({ ...row, sortOrder }));
}

export async function deleteFaqItem(id: string): Promise<FaqRecord[]> {
  const supabase = createAdminClient();
  const { error } = await supabase.from("faq_items").delete().eq("id", id);
  if (error) {
    throw new Error(error.message);
  }

  return loadAdminFaqItems();
}

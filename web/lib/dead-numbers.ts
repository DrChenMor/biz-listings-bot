/** Phone numbers Tom found don't work, for every business: no agent asks him to call one again. Server only. */
import { db } from "./db";
import { DEAD_NUMBERS, type DeadNumbers, digits, readDead } from "./happened";

export async function deadNumbers(): Promise<DeadNumbers> {
  const { data } = await db().from("settings").select("value").eq("key", DEAD_NUMBERS).maybeSingle();
  return readDead(data?.value);
}

async function save(dead: DeadNumbers, who: string): Promise<void> {
  const { error } = await db().from("settings").upsert({ key: DEAD_NUMBERS, value: JSON.stringify(dead), updated_by: who, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

/** Remembers it, and returns its key when it wasn't known yet. */
export async function markDead(number: string, who: string): Promise<string | null> {
  const key = digits(number), dead = await deadNumbers();
  if (key.length < 6 || dead[key]) return null;
  await save({ ...dead, [key]: { number, by: who, at: new Date().toISOString() } }, who);
  return key;
}

export async function forgetDead(key: string, who: string): Promise<void> {
  const dead = await deadNumbers();
  delete dead[key];
  await save(dead, who);
}

"use server";
import type {Resolved} from "@/lib/uploads/save";
export type UploadState = { error?: string; ok?: string; fileName?: string; rows?: Resolved[]; problems?: string[] } | undefined;
// Original reports are parsed only in the existing authorized isolated ingestion workflow.
// This former browser upload path cannot accept files, manual rows or unverified names.
export async function previewAction():Promise<UploadState>{return {error:"Manual uploads are disabled. Verified property-level aggregates are synced automatically."};}
export async function saveAction():Promise<UploadState>{return {error:"Manual uploads are disabled. No data was saved."};}

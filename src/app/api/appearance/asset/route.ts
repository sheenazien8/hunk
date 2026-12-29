import { NextResponse } from "next/server"
import { FONT_MAX_BYTES, listAssets, saveAsset } from "@/server/appearance"
import { HttpError, withErrors } from "@/server/http"

export const GET = withErrors("Failed to list assets", async () => NextResponse.json({ assets: await listAssets() }))

export const POST = withErrors("Failed to upload", async req => {
  if (Number(req.headers.get("content-length")) > FONT_MAX_BYTES + 64 * 1024) throw new HttpError(413, "File is too large")
  const form = await req.formData().catch(() => null)
  const file = form?.get("file")
  if (!(file instanceof File)) throw new HttpError(400, "Missing file")
  return NextResponse.json(await saveAsset(String(form?.get("kind")), file.name, Buffer.from(await file.arrayBuffer())))
})

import { type NextRequest, NextResponse } from "next/server"
import { readAsset, removeAsset } from "@/server/appearance"
import { withErrors } from "@/server/http"

const assetId = (req: NextRequest) => req.nextUrl.pathname.split("/").pop() ?? ""

export const GET = withErrors("Failed to read asset", async req => {
  const { data, type } = await readAsset(assetId(req))
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": type,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  })
})

export const DELETE = withErrors("Failed to delete asset", async req => {
  await removeAsset(assetId(req))
  return NextResponse.json({ ok: true })
})

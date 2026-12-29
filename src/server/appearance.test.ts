import os from "os"
import path from "path"
import { mkdtemp, rm } from "fs/promises"
import { NextRequest } from "next/server"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { DELETE, GET } from "@/app/api/appearance/asset/[id]/route"
import { POST } from "@/app/api/appearance/asset/route"
import { DEFAULT_APPEARANCE } from "@/lib/settings/appearance"
import { ICON_MAX_BYTES, resolveAppearance } from "./appearance"

let dir = ""
beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "hunk-assets-"))
  process.env.HUNK_ASSETS_DIR = dir
})
afterAll(async () => {
  delete process.env.HUNK_ASSETS_DIR
  await rm(dir, { recursive: true, force: true })
})

function upload(kind: string, content: string | Uint8Array<ArrayBuffer>) {
  const form = new FormData()
  form.set("kind", kind)
  form.set("file", new File([content], "my-file"))
  return POST(new NextRequest("http://localhost/api/appearance/asset", { method: "POST", body: form }))
}

const request = (id: string) => new NextRequest(`http://localhost/api/appearance/asset/${id}`)

describe("appearance assets", () => {
  it("stores, serves and deletes a valid upload", async () => {
    const { id } = await (await upload("icon", '<svg xmlns="http://www.w3.org/2000/svg"></svg>')).json()
    const res = await GET(request(id))
    expect(res.status).toBe(200)
    expect(res.headers.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox")
    expect((await resolveAppearance({ ...DEFAULT_APPEARANCE, favicon: id })).favicon).toBe(id)
    await DELETE(request(id))
    expect((await resolveAppearance({ ...DEFAULT_APPEARANCE, favicon: id })).favicon).toBe("default")
  })

  it("rejects the wrong type and oversize files", async () => {
    expect((await upload("font", "<svg></svg>")).status).toBe(400)
    expect((await upload("icon", "<html></html>")).status).toBe(400)
    expect((await upload("other", "wOF2")).status).toBe(400)
    expect((await upload("icon", new Uint8Array(ICON_MAX_BYTES + 1))).status).toBe(413)
  })

  it("rejects traversal ids", async () => {
    expect((await GET(request("..%2Fsettings.json"))).status).toBe(400)
  })
})

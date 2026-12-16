import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "fs"
import os from "os"
import path from "path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { invalidateProjects, listProjects } from "./config"
import { HttpError } from "./http"
import { resolveInRepo, resolveRepo } from "./repo"

describe("resolveInRepo", () => {
  const repo = "/srv/repo"

  it("resolves paths inside the repo", () => {
    expect(resolveInRepo(repo, "src/a.ts")).toBe(path.join(repo, "src/a.ts"))
    expect(resolveInRepo(repo, "src/../b.ts")).toBe(path.join(repo, "b.ts"))
  })

  it.each(["../etc/passwd", "/etc/passwd", ".", "", "../repo2/x", "src/../../x"])("rejects %j", rel => {
    expect(() => resolveInRepo(repo, rel)).toThrow(HttpError)
  })
})

describe("resolveRepo", () => {
  afterEach(() => vi.unstubAllEnvs())

  it("defaults to the first project", async () => {
    expect(await resolveRepo(null)).toBe(listProjects()[0].dir)
  })

  it("accepts listed projects, including an equivalent spelling", async () => {
    expect(await resolveRepo(listProjects()[0].dir + "/")).toBe(listProjects()[0].dir + "/")
  })

  it("rejects unlisted repos with 403", async () => {
    await expect(resolveRepo("/etc")).rejects.toSatisfy(e => e instanceof HttpError && e.status === 403)
  })

  it("allows any repo when HUNK_ALLOW_ANY_REPO=1", async () => {
    vi.stubEnv("HUNK_ALLOW_ANY_REPO", "1")
    expect(await resolveRepo("/etc")).toBe("/etc")
  })
})

describe("resolveRepo with a symlinked project dir", () => {
  let tmp: string

  beforeEach(() => {
    tmp = mkdtempSync(path.join(os.tmpdir(), "hunk-symlink-"))
    mkdirSync(path.join(tmp, "real", ".git"), { recursive: true })
    symlinkSync(path.join(tmp, "real"), path.join(tmp, "link"))
    writeFileSync(
      path.join(tmp, "projects.json"),
      JSON.stringify({ projects: [{ name: "Linked", dir: path.join(tmp, "link") }] }),
    )
    vi.stubEnv("HUNK_PROJECTS_PATH", path.join(tmp, "projects.json"))
    invalidateProjects()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    invalidateProjects()
    rmSync(tmp, { recursive: true, force: true })
  })

  it("accepts the real path of a project listed through a symlink", async () => {
    const real = path.join(tmp, "real")
    expect(await resolveRepo(real)).toBe(real)
  })
})

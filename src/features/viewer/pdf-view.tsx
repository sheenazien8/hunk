import { ExternalLink } from "lucide-react"
import { basename } from "@/features/files/file-types"
import { api } from "@/lib/api-client"

// The browser's own PDF viewer, fed by /api/git/raw. The link is the fallback
// for browsers that refuse to render a PDF inside a frame (iOS Safari).
export function PdfView({ repoPath, file }: { repoPath: string; file: string }) {
  const src = api.rawUrl(repoPath, file)
  return (
    <div className="flex h-full min-h-96 flex-col">
      <div className="flex shrink-0 items-center justify-end border-b border-border px-2 py-1">
        <a
          href={src}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-accent-foreground"
        >
          <ExternalLink size={13} /> Open in new tab
        </a>
      </div>
      <iframe src={src} title={basename(file)} className="min-h-0 w-full flex-1 border-0 bg-muted" />
    </div>
  )
}

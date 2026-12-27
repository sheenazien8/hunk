import { useId, useState } from "react"
import { FilePlus } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { validateName } from "./file-ops"

interface FormProps {
  dir: string
  folders: string[]
  existing: ReadonlySet<string>
  busy: boolean
  onCreate: (path: string) => void
}

export function NewFileDialog({ open, onOpenChange, ...form }: FormProps & {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[460px]">
        <NewFileForm {...form} onCancel={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function NewFileForm({ dir, folders, existing, busy, onCreate, onCancel }: FormProps & { onCancel: () => void }) {
  const [path, setPath] = useState(dir ? `${dir}/` : "")
  const [touched, setTouched] = useState(false)
  const listId = useId()
  const errorId = useId()
  const error = validateName(path, { dir: "", existing })
  const showError = touched && !!error

  const submit = () => {
    setTouched(true)
    if (!error && !busy) onCreate(path.trim())
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>New file</DialogTitle>
        <DialogDescription>Path relative to the repository root. Missing folders are created.</DialogDescription>
      </DialogHeader>
      <div className="space-y-1">
        <Input
          aria-label="File path"
          placeholder="path/to/file.ts"
          value={path}
          list={listId}
          aria-invalid={showError}
          aria-describedby={showError ? errorId : undefined}
          onChange={e => setPath(e.target.value)}
          onFocus={e => e.target.setSelectionRange(path.length, path.length)}
          onKeyDown={e => {
            if (e.key === "Enter") submit()
          }}
          autoFocus
          spellCheck={false}
          autoComplete="off"
        />
        <datalist id={listId}>
          {folders.map(f => <option key={f} value={`${f}/`} />)}
        </datalist>
        {showError && <p id={errorId} className="text-xs text-destructive">{error}</p>}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>Cancel</Button>
        <Button onClick={submit} disabled={busy || showError}>
          <FilePlus size={14} className="mr-2" />
          Create
        </Button>
      </DialogFooter>
    </>
  )
}

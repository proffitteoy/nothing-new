import type { QuartzConfig } from "../cfg"
import type { FullSlug } from "./path"

export interface Argv {
  directory: string
  verbose: boolean
  concurrency?: number
}

export interface BuildCtx {
  argv: Argv
  cfg: QuartzConfig
  allSlugs: FullSlug[]
}

export type WorkerSerializableBuildCtx = Omit<BuildCtx, "cfg">

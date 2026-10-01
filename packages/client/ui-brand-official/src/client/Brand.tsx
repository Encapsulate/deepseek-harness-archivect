import { BrandWordmark, FishLogo } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SidebarBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-sidebar/client'
import css from './Brand.module.css'

/**
 * Render the official mark with the presentation requested by its host surface.
 * @param props - Host-supplied mark presentation.
 * @returns the official whale mark.
 */
export function OfficialBrandMark({ size }: SidebarBrandMarkOwnerProps) {
  return <FishLogo size={size} />
}

/**
 * Render the official name artwork without its independently slotted mark.
 * @returns the official name wordmark.
 */
export function OfficialBrandName() {
  return <BrandWordmark includeMark={false} />
}

/** Owner-local mark used by the Archivect build profile. */
export function ArchiveBrandMark({ size }: SidebarBrandMarkOwnerProps) {
  return <span className={css.archiveMark} style={{ fontSize: size }} aria-hidden="true">ᛉ</span>
}

/** Owner-local wordmark used by the Archivect build profile. */
export function ArchiveBrandName() {
  return <span className={css.archiveName}>ARCHIVE // NODE</span>
}

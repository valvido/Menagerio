// The ui kit: the design system from design/ as React components.
// Screens import from here only. Importing it loads the fonts and styles once.
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter-tight/400.css'
import '@fontsource/inter-tight/500.css'
import '@fontsource/geist-mono/400.css'
import '@fontsource/geist-mono/500.css'
import '../../../design/arbio.css'
import './ui.css'
import './layouts/layouts.css'

export { Button, ButtonLabel, ButtonLink, type ButtonProps, type ButtonLinkProps, type ButtonVariant, type ButtonSize } from './Button'
export { Input, TextArea, Select, Checkbox, ChoiceCard, type InputProps, type TextAreaProps, type SelectProps, type SelectOption, type CheckboxProps, type ChoiceCardProps } from './fields'
export { SegmentedToggle, type SegmentedToggleProps, type SegmentOption } from './SegmentedToggle'
export { Chip, ChipLink, type ChipProps } from './Chip'
export { isUnder } from './paths'
export { Switch, type SwitchProps } from './Switch'
export { Pill, CaseStatusPill, JobStatusPill, UrgencyPill, type PillProps } from './Pill'
export { Tag, TagBrand, TagButton, Scope } from './tags'
export { Card, Panel, Attn, Inverse, Glass, type SurfaceProps, type GlassProps } from './surfaces'
export { Bubble, SysLine, TypingBubble, type BubbleProps } from './chat'
export { CanvasGrid, CanvasNode, FieldGroup, type CanvasNodeProps } from './canvas'
export { Orb, OrbButton, type OrbProps, type OrbState } from './Orb'
export { Avatar, AvatarButton, IconTile, Count, Kbd, Row, Divider, TextLink, NavItem, type AvatarProps, type CountTone, type NavItemProps } from './misc'
export { Display, Mono, Text, type DisplaySize, type TextTone } from './type'
export { Icon, type IconName } from './Icon'
export { Wordmark } from './Wordmark'
export { PhotoPicker, PhotoStrip, type PhotoTile } from './photos'
export { ThemeProvider, ThemeToggle, type ThemeProviderProps, type ThemeStorage } from './ThemeProvider'
export { useTheme, type ThemeState } from './themeContext'
export type { Theme, ThemePreference } from './theme'
export {
  caseStatusLook,
  jobStatusLook,
  urgencyLook,
  scopeLabel,
  type PillTone,
  type PillLook,
  type CaseStatus,
  type JobStatus,
  type JobWaitingFor,
  type Urgency,
  type JobScope,
} from './status'
export { initialsOf } from './initials'
export { PhoneLayout, type PhoneLayoutProps } from './layouts/PhoneLayout'
export { AdminLayout, type AdminLayoutProps, type AdminNavSection } from './layouts/AdminLayout'
export { DeskLayout, type DeskLayoutProps } from './layouts/DeskLayout'
export { SectionTabs, type SectionTab } from './layouts/SectionTabs'
export type { NavEntry, LayoutUser } from './layouts/nav'
export { usePhone, PHONE_QUERY } from './usePhone'

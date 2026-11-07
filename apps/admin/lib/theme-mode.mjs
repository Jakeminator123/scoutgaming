// Lägesvalet ligger i packages/ui/theme-mode.mjs bredvid tokens.css. Studios befintliga konsumenter
// (app/layout.tsx, Admins temaväxlare, partnerportalen) läser det härifrån tills de importerar paketet.
export * from '../../../packages/ui/theme-mode.mjs';

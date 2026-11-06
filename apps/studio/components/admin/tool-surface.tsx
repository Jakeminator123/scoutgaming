// Verktygsytan: det som flyttats oförändrat från gamla Admin (klippkartan och dess kedja) står i den här rutan
// på Admins Next-sidor. Stilmallen laddas bara av sidor som använder ytan, aldrig av Partnerportalen eller
// inloggningen, och dess förflygning gäller bara här inne (tools/admin-tool-css.cjs). portal.css och
// app/globals.css lämnar ytan i fred med :where(:not(.admin-tool *)). Kitets Radix-lager monteras här
// (toolPortalRoot i client/admin/components/ui/kit.tsx). docs/plans/ADMIN-NY.md.
import type { ReactNode } from 'react';
import { enableAdminDocuments } from '../../client/runtime/admin-routing.mjs';
import '@xyflow/react/dist/style.css';
import '../../client/admin/app/globals.css';
import './tool-surface.css';

// Verktygen byter dokument mellan Admins sidor (client/runtime/admin-routing.mjs).
enableAdminDocuments();

export function ToolSurface({ children }: { children: ReactNode }) {
  return <div className="admin-tool preview-admin font-sans antialiased">{children}</div>;
}

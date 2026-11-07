import type { DemoAdministration, DemoForm, DemoKey, DemoLaunch, DemoPermissions } from '../../client/admin/lib/demo-builder.mjs';

export type DemoTable = { id: string; name: string; dealers: { id: string; name: string }[]; hinder: string };
export type DemoLinkCompany = { id: string; slug: string; name: string };
export type DemoLinkChoice = { tableId: string; dealerId: string; form: DemoForm };
export type DemoLinkState = { open: boolean; loading: boolean; loadError: string; permissions: DemoPermissions | null; tables: DemoTable[]; choice: DemoLinkChoice; busy: boolean; phase: '' | 'create' | 'launch';
  result: DemoLaunch | null; error: { message: string; key: DemoKey | null } | null; closing: 'idle' | 'busy' | 'done'; closeError: string };
export type DemoLinkView = { tables: DemoTable[]; table: DemoTable | null; dealer: { id: string; name: string } | null; hinder: string; missing: string; orphan: boolean; keyName: string; key: DemoKey | null; canStart: boolean };
export type DemoLinkFlow = {
  getState(): DemoLinkState;
  subscribe(listener: () => void): () => void;
  open(): Promise<void>;
  reload(): Promise<void>;
  close(): boolean;
  stop(): void;
  change(patch: Partial<{ tableId: string; dealerId: string } & DemoForm>): void;
  start(): Promise<void>;
  end(): Promise<void>;
  reset(): void;
};

export function demoTables(administration: Pick<DemoAdministration, 'rooms'> | { rooms: unknown[] }, operatorId: string): DemoTable[];
export function demoLinkView(state: DemoLinkState): DemoLinkView;
export function createDemoLink(options: { company: DemoLinkCompany; tables: DemoTable[]; fetchImpl?: typeof fetch }): DemoLinkFlow;

export interface ServerInteractivePlugin<TExport = unknown> {
  readonly id: string;
  hydrate(): void;
  getExportData(): TExport;
}

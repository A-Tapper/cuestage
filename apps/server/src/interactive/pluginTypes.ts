export interface ServerInteractivePlugin<TExport = unknown> {
  readonly id: string;
  getExportData(): TExport;
}

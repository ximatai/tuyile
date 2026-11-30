import type { ExternalAgentAccess } from "./external-agent.js";
import type { AgentRepository } from "./agent.js";
import type { ExtensionsRepository } from "./extensions.js";
import type { ImageCapability, ToolBinding } from "@tuyile/contracts";
import type {
  ImageWorkInput,
  ImagePolicy,
  ImageTask,
  ImageUsage,
  Principal,
  ProviderInput,
  ProviderView,
  ReviewTask,
} from "@tuyile/contracts";
import type {
  StoredAsset,
  AssetBytes,
  WorkItem,
  Dispatch,
} from "./creation.js";
import type { checkAdmissionBudget } from "./creation-policy.js";
export interface AdmissionSnapshot {
  day: string;
  budget: Parameters<typeof checkAdmissionBudget>[0];
}
export interface PreparedAsset extends StoredAsset {
  ordinal: number | null;
  reservedBytes: number;
}
export interface OutputSettlement {
  outputId: string;
  taskId: string;
  workspaceId: string;
  userId: string;
  day: string;
}
export interface OutputsRepository {
  record(asset: PreparedAsset, attemptId: string): Promise<OutputSettlement>;
}
export interface TasksRepository {
  resolveTextSources(
    p: Principal,
    projectId: string,
    ids: string[],
    revision?: number,
  ): Promise<import("@tuyile/contracts").TextSource[]>;
  existingAdmission(
    p: Principal,
    input: ImageWorkInput,
    tool: ToolBinding,
    external?: ExternalAgentAccess,
  ): Promise<ImageTask | null>;
  insert(
    p: Principal,
    input: ImageWorkInput,
    snapshot: AdmissionSnapshot,
    providerId: string,
    tool: ToolBinding,
    textSources?: import("@tuyile/contracts").TextSource[],
    autoPlace?: boolean,
    submissionGroup?: string,
  ): Promise<ImageTask>;
  tasks(
    p: Principal,
    projectId?: string,
    offset?: number,
  ): Promise<ImageTask[]>;
  task(p: Principal, id: string, projectId?: string): Promise<ImageTask>;
  recover(p: Principal, projectId: string, key: string): Promise<ImageTask>;
  cancel(p: Principal, id: string): Promise<void>;
}
export interface AssetsRepository {
  reserveDerivative(p: Principal, sourceId: string): Promise<StoredAsset>;
  reserveSvgRevision(
    p: Principal,
    sourceId: string,
    image: AssetBytes,
  ): Promise<StoredAsset>;
  svgRevisions(
    p: Principal,
    sourceId: string,
  ): Promise<import("@tuyile/contracts").SvgRevision[]>;
  uploads(p: Principal, offset?: number): Promise<StoredAsset[]>;
  reserveUpload(p: Principal): Promise<StoredAsset>;
  prepareCommit(
    asset: StoredAsset,
    image: AssetBytes,
  ): Promise<PreparedAsset | null>;
  publish(asset: PreparedAsset, image: AssetBytes): Promise<void>;
  pin(p: Principal, taskId: string, referenceIds: string[]): Promise<void>;
  abandonAsset(asset: StoredAsset): Promise<boolean>;
  asset(p: Principal, id: string): Promise<StoredAsset>;
  deleteAsset(p: Principal, id: string): Promise<StoredAsset>;
  finalizeDelete(asset: StoredAsset): Promise<void>;
  staleAssets(): Promise<StoredAsset[]>;
}
export interface QuotaRepository {
  admission(
    p: Principal,
    input: ImageWorkInput,
    day?: string,
  ): Promise<AdmissionSnapshot>;
  reserve(
    p: Principal,
    taskId: string,
    snapshot: AdmissionSnapshot,
  ): Promise<void>;
  consume(output: OutputSettlement): Promise<void>;
  usage(p: Principal): Promise<ImageUsage>;
  getPolicy(p: Principal, userId: string): Promise<ImagePolicy>;
  setPolicy(p: Principal, userId: string, policy: ImagePolicy): Promise<void>;
  review(p: Principal): Promise<ReviewTask[]>;
  resolve(
    p: Principal,
    id: string,
    confirmed: number,
    reason: string,
  ): Promise<void>;
}
export interface ProvidersRepository {
  current(input?: Pick<ImageWorkInput, "model" | "modelSelectionId">): Promise<{
    id: string;
    models: string[];
    capabilities: ImageCapability[];
    selectionId?: string;
  }>;
  saveProvider(p: Principal, input: ProviderInput): Promise<ProviderView>;
  providers(p: Principal): Promise<ProviderView[]>;
  revokeProvider(p: Principal, id: string): Promise<void>;
}
export interface ExecutionRepository {
  recordUsage(
    id: string,
    usage: import("./model-usage.js").ModelUsage,
  ): Promise<void>;
  startWorker(): Promise<void>;
  claim(activeUserIds: string[], activeCount: number): Promise<WorkItem | null>;
  stopRequested(task: WorkItem): Promise<boolean>;
  dispatch(
    task: WorkItem,
    ordinal: number,
    retry: number,
  ): Promise<Dispatch | null>;
  attemptResult(
    id: string,
    state: "received" | "rejected" | "unknown",
    status?: number,
    code?: string,
  ): Promise<void>;
  references(task: WorkItem): Promise<StoredAsset[]>;
  outputIntent(task: WorkItem, ordinal: number): Promise<StoredAsset>;
  finish(
    task: WorkItem,
    errorCode?: string,
    cancelled?: boolean,
  ): Promise<void>;
}
export interface CreationUnitOfWork {
  catalog: import("./model-catalog.js").ModelCatalogRepository;
  agent: AgentRepository;
  extensions: ExtensionsRepository;
  outputs: OutputsRepository;
  tasks: TasksRepository;
  assets: AssetsRepository;
  quota: QuotaRepository;
  providers: ProvidersRepository;
  execution: ExecutionRepository;
}
export type CreationLock = {
  owners: string[];
  queue?: boolean;
  planning?: boolean;
  extensions?: boolean;
  catalog?: boolean;
  taskId?: string;
  attemptId?: string;
  taskState?: "queued" | "running" | "unfinished";
};
export interface CreationStore {
  read<T>(run: (repositories: CreationUnitOfWork) => Promise<T>): Promise<T>;
  write<T>(
    lock: CreationLock,
    run: (repositories: CreationUnitOfWork) => Promise<T>,
  ): Promise<T>;
}
export type ImageExecutionOperations = ExecutionRepository &
  Pick<AssetsRepository, "abandonAsset" | "finalizeDelete" | "staleAssets"> & {
    commitAsset(
      asset: StoredAsset,
      image: AssetBytes,
      attemptId?: string,
    ): Promise<void>;
  };

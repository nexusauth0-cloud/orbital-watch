import {
  PostgresCatalogueRepository,
  PostgresProviderCacheRepository,
  PostgresSyncLockRepository,
} from "@/lib/data/repositories/postgres";
import type {
  CatalogueRepository,
  ProviderCacheRepository,
  SyncLockRepository,
} from "@/lib/data/repositories/types";

let catalogueRepository: CatalogueRepository | null = null;
let providerCacheRepository: ProviderCacheRepository | null = null;
let syncLockRepository: SyncLockRepository | null = null;

export function getCatalogueRepository(): CatalogueRepository {
  if (!catalogueRepository) catalogueRepository = new PostgresCatalogueRepository();
  return catalogueRepository;
}

export function getProviderCacheRepository(): ProviderCacheRepository {
  if (!providerCacheRepository) providerCacheRepository = new PostgresProviderCacheRepository();
  return providerCacheRepository;
}

export function getSyncLockRepository(): SyncLockRepository {
  if (!syncLockRepository) syncLockRepository = new PostgresSyncLockRepository();
  return syncLockRepository;
}

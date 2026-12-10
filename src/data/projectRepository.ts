import type { Project } from '../domain/model'
import { validateProjectValue } from './transfer'

const databaseName = 'spiegelforge-sentinel'
const objectStoreName = 'projects'

function openProjectDatabase(): Promise<IDBDatabase> {
  if (!globalThis.indexedDB) {
    return Promise.reject(new Error('IndexedDB is unavailable in this browser. Project saving is not available in this context.'))
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(objectStoreName)) {
        database.createObjectStore(objectStoreName, { keyPath: 'id' })
      }
    }
    request.onerror = () => reject(new Error(`Could not open local project storage: ${request.error?.message ?? 'unknown browser storage error'}`))
    request.onblocked = () => reject(new Error('Local project storage is blocked by another open Sentinel tab. Close older tabs and retry.'))
    request.onsuccess = () => {
      const database = request.result
      database.onversionchange = () => database.close()
      resolve(database)
    }
  })
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(new Error(`Local project storage failed: ${transaction.error?.message ?? 'transaction error'}`))
    transaction.onabort = () => reject(new Error(`Local project storage transaction was aborted: ${transaction.error?.message ?? 'unknown reason'}`))
  })
}

export class ProjectRepository {
  async save(project: Project): Promise<void> {
    const snapshot: unknown = JSON.parse(JSON.stringify(project))
    const validated = validateProjectValue(snapshot)
    const database = await openProjectDatabase()
    try {
      const transaction = database.transaction(objectStoreName, 'readwrite')
      transaction.objectStore(objectStoreName).put(validated)
      await transactionDone(transaction)
    } finally {
      database.close()
    }
  }

  async list(): Promise<Project[]> {
    const database = await openProjectDatabase()
    try {
      const transaction = database.transaction(objectStoreName, 'readonly')
      const request = transaction.objectStore(objectStoreName).getAll()
      const transactionComplete = transactionDone(transaction)
      const result = new Promise<unknown[]>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(new Error(`Could not read local projects: ${request.error?.message ?? 'read error'}`))
      })
      const [storedProjects] = await Promise.all([result, transactionComplete])
      return storedProjects.map((project) => validateProjectValue(project))
    } finally {
      database.close()
    }
  }

  async remove(projectId: string): Promise<void> {
    const database = await openProjectDatabase()
    try {
      const transaction = database.transaction(objectStoreName, 'readwrite')
      transaction.objectStore(objectStoreName).delete(projectId)
      await transactionDone(transaction)
    } finally {
      database.close()
    }
  }
}

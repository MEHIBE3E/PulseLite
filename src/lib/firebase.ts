import {initializeApp} from 'firebase/app';
import {getAuth, GoogleAuthProvider} from 'firebase/auth';
import {doc, getDocFromServer, getFirestore} from 'firebase/firestore';

const PULSELITE_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyB3WbKxnLwLzGvBKAB4OAGFTsO_dtp25cU',
  authDomain: 'pulselite-83b91.firebaseapp.com',
  projectId: 'pulselite-83b91',
  storageBucket: 'pulselite-83b91.firebasestorage.app',
  messagingSenderId: '541138247157',
  appId: '1:541138247157:web:b7f9461e214561558214bc',
};

const envApiKey = (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined)?.trim() || '';
const envProjectId = (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined)?.trim() || '';
const envAuthDomain = (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined)?.trim() || '';
const envStorageBucket = (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined)?.trim() || '';
const envMessagingSenderId = (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined)?.trim() || '';
const envAppId = (import.meta.env.VITE_FIREBASE_APP_ID as string | undefined)?.trim() || '';
const envDatabaseId = (import.meta.env.VITE_FIREBASE_DATABASE_ID as string | undefined)?.trim() || '';

const hasEnvFirebaseConfig = Boolean(envApiKey && envProjectId);

if (!hasEnvFirebaseConfig && (envApiKey || envProjectId || envAppId)) {
  console.warn(
    'Incomplete VITE_FIREBASE_* configuration: both VITE_FIREBASE_API_KEY and VITE_FIREBASE_PROJECT_ID are required. Falling back to pulselite-83b91 config.'
  );
}

const firebaseConfig = hasEnvFirebaseConfig
  ? {
      apiKey: envApiKey,
      authDomain: envAuthDomain || `${envProjectId}.firebaseapp.com`,
      projectId: envProjectId,
      storageBucket: envStorageBucket || `${envProjectId}.firebasestorage.app`,
      messagingSenderId: envMessagingSenderId,
      appId: envAppId,
    }
  : PULSELITE_FIREBASE_CONFIG;

const PULSELITE_DATABASE_ID = 'ai-studio-remixpulselitemu-3a7e1e00-dbe6-42a3-81bb-f5a122b65413';

const firestoreDatabaseId = hasEnvFirebaseConfig ? envDatabaseId : PULSELITE_DATABASE_ID;

const app = initializeApp(firebaseConfig);
export const db =
  firestoreDatabaseId && firestoreDatabaseId !== '(default)'
    ? getFirestore(app, firestoreDatabaseId)
    : getFirestore(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.addScope('https://www.googleapis.com/auth/youtube.readonly');

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

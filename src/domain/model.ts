export type ComponentType = 'service' | 'rds' | 'sqs';

export interface SecurityFinding {
  file: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  message: string;
  metadata?: Record<string, string>;
}

export interface ComponentNode {
  name: string;
  category: ComponentType;
  language?: string;
  sourcePath?: string;
  exposedPublicly: boolean;
  findings: SecurityFinding[];
}

export interface Connection {
  caller: string;
  callee: string;
}

export interface CallChain {
  hops: string[];
}
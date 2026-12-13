declare module "pdf-parse" { const parse: (b: Buffer) => Promise<{ text: string; numpages: number }>; export default parse; }
declare module "bcryptjs" {
  export function hash(value: string, rounds: number): Promise<string>;
  export function compare(value: string, hash: string): Promise<boolean>;
  const bcrypt: { hash: typeof hash; compare: typeof compare };
  export default bcrypt;
}
declare namespace Express { interface Request { userId?: string } }

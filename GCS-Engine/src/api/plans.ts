import { z } from 'zod';
import { exportPlan, importPlan, type MissionPlan } from '../services/index.js';
import type { MissionDataServiceApi } from './index.js';

const type = z.enum(['mission','fence','rally']);
const input = z.strictObject({ format:z.enum(['plan','wpl','json']), text:z.string().min(1), type:type.optional(), firstRow:z.enum(['home','action']).optional() });
const output = z.strictObject({ format:z.enum(['plan','wpl','json']), data:z.record(z.string(),z.unknown()) });

export function convertPlan(service: MissionDataServiceApi, operation: 'import' | 'export', body: unknown) {
  if (operation === 'import') {
    const { format,text,type,firstRow } = input.parse(body);
    if (format === 'plan') {
      const data = importPlan(text);
      for (const section of [data.mission,data.fence,data.rally]) service.validatePlan(section);
      return { data };
    }
    return { data: format === 'wpl' ? service.importWpl(text,type,firstRow) : service.importJson(text) };
  }
  const { format,data } = output.parse(body);
  if (format === 'plan') {
    const bundle = data as ReturnType<typeof importPlan>;
    for (const section of [bundle.mission,bundle.fence,bundle.rally]) service.validatePlan(section);
    return { text: exportPlan(bundle) };
  }
  const plan = data as unknown as MissionPlan;
  return { text: format === 'wpl' ? service.exportWpl(plan) : service.exportJson(plan) };
}

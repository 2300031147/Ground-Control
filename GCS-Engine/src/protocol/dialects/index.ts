import {
  GENERATED_ENUMS,
  GENERATED_MESSAGES,
  type MavMessageDef,
} from '../generated/mavlink-definitions.js';

export class DialectRegistry {
  private readonly byId = new Map<number, MavMessageDef>();
  private readonly byName = new Map<string, MavMessageDef>();
  private readonly enums = new Map<string, Readonly<Record<string, number>>>();

  constructor() {
    for (const msg of GENERATED_MESSAGES) {
      this.byId.set(msg.id, msg);
      this.byName.set(msg.name, msg);
    }
    for (const [name, entries] of Object.entries(GENERATED_ENUMS)) {
      this.enums.set(name, entries);
    }
  }

  registerMessages(messages: readonly MavMessageDef[], overwrite = false): void {
    for (const msg of messages) {
      if (!overwrite && this.byId.has(msg.id)) continue;
      this.byId.set(msg.id, msg);
      this.byName.set(msg.name, msg);
    }
  }

  registerEnum(name: string, entries: Readonly<Record<string, number>>): void {
    this.enums.set(name, entries);
  }

  getMessageById(id: number): MavMessageDef | undefined {
    return this.byId.get(id);
  }

  getMessageByName(name: string): MavMessageDef | undefined {
    return this.byName.get(name);
  }

  listSupportedMessages(): readonly MavMessageDef[] {
    return [...this.byId.values()].sort((a, b) => a.id - b.id);
  }

  getEnum(name: string): Readonly<Record<string, number>> | undefined {
    return this.enums.get(name);
  }

  getEnumEntryName(enumName: string, value: number): string | undefined {
    const entries = this.enums.get(enumName);
    if (!entries) return undefined;
    for (const [k, v] of Object.entries(entries)) {
      if (v === value) return k;
    }
    return undefined;
  }
}

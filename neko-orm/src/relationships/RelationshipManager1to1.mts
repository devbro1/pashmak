import type { Query } from '@devbro/neko-sql';
import type { BaseModel } from '../baseModel.mjs';
import { RelationshipManager } from './RelationshipManager.mjs';
import type { AssociationOptions, RelationFactoryOptionsType } from './types.mjs';

export class RelationshipManager1to1<Source extends BaseModel, Target extends BaseModel> extends RelationshipManager<
  Source,
  Target
> {
  constructor(options: RelationFactoryOptionsType) {
    super(options);
  }

  async get(): Promise<Target | undefined> {
    const q = await this.getQuery();
    const rows = await q.get();

    if (rows.length === 0) {
      return undefined;
    }

    return this.targetModel.newInstance<Target>(rows[0], true);
  }

  async associate(obj: Target, options: AssociationOptions = { sync: true }) {
    const updates: Record<string, any> = {};
    Object.entries(this.target_keys).forEach(([local_key, target_key]) => {
      updates[target_key] = this.sourceObject[local_key];
    });

    obj.fill(updates);
    if (this.preAssociate) {
      await this.preAssociate(obj);
    }
    options.sync && (await obj.save());
  }

  async dissociate(obj: Target, options: AssociationOptions = { sync: true }) {
    const updates: Record<string, any> = {};
    Object.entries(this.target_keys).forEach(([local_key, target_key]) => {
      updates[target_key] = undefined;
    });

    obj.fill(updates);
    options.sync && (await obj.save());
  }

  async getBaseQuery(): Promise<Query> {
    const q: Query = await this.targetModel.getQuery();
    Object.entries(this.target_keys).map(([local_key, target_key]) => {
      q.whereOp(target_key, '=', this.sourceObject[local_key]);
    });
    q.limit(1);

    return q;
  }
}

import {
  BaseController,
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Request,
} from "@devbro/pashmak/router";
import { ctx } from "@devbro/pashmak/context";
import { {{className}}Service } from "@/app/features/{{classNameLower}}/{{className}}Service";
{{#if validationHelper}}
import { ValidatedRequest } from "@/helpers/validation";
import {
  create{{className}}Validation,
  update{{className}}Validation,
  type Create{{className}}Type,
  type Update{{className}}Type,
} from "@/app/features/{{classNameLower}}/{{className}}Validations";
{{/if}}

@Controller("/api/v1/{{routeName}}")
export class {{className}}Controller extends BaseController {
  private service = new {{className}}Service();

  @Get()
  async list() {
    const params = ctx().get<Request>('request').query!;
    return await this.service.list(params);
  }

  @Post()
{{#if validationHelper}}
  async create(
    @ValidatedRequest(create{{className}}Validation) body: Create{{className}}Type,
  ) {
    return await this.service.create(body);
  }
{{else}}
  async create() {
    return await this.service.create({});
  }
{{/if}}

  @Get({ path: "/:id" })
  async get(@Param("id") id: string) {
    return await this.service.findById(id);
  }

  @Put({ path: "/:id" })
{{#if validationHelper}}
  async update(
    @Param("id") id: string,
    @ValidatedRequest(update{{className}}Validation) body: Update{{className}}Type,
  ) {
    return await this.service.update(id, body);
  }
{{else}}
  async update(@Param("id") id: string) {
    return await this.service.update(id, {});
  }
{{/if}}

  @Delete({ path: "/:id" })
  async delete(@Param("id") id: string) {
    return await this.service.delete(id);
  }
}

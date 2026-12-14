import { BaseController, Controller, Delete, Get, Model, Param, Post, Put } from "@devbro/pashmak/router";
{{#if hasValidatedRequest}}
import { ValidatedRequest } from "@/helpers/validation";
{{/if}}
import { {{className}} } from "@/app/models";

{{{validationSchemas}}}

@Controller("/api/v1/{{routeName}}")
export class {{className}}Controller extends BaseController {
  @Get()
  async list() {

  }

  @Post()
  async create({{#if hasValidatedRequest}}@ValidatedRequest(create{{className}}Validation) body: Create{{className}}Type{{/if}}) {

  }

  @Get({ path: "/:id" })
  async get(@Param("id") id: string, @Model({{className}}, 'id') {{classNameLower}}: {{className}}) {

    return {{classNameLower}};
  }

  @Put({ path: "/:id" })
  async update(
    @Model({{className}}, 'id') {{classNameLower}}: {{className}},{{#if hasValidatedRequest}}
    @ValidatedRequest(update{{className}}Validation) body: Update{{className}}Type{{/if}}
  ) {

  }

  @Delete({ path: "/:id" })
  delete(@Param("id") id: string) {
  }
}

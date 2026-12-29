import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, getSchemaPath, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { ProblemDto } from './common/problem.dto.js';

export function buildOpenApi(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('ERP core API')
    .setDescription(
      'Amounts are whole numbers in minor units (cents). Quantities are whole numbers of the ' +
        "product's unit. Errors are problem+json documents with a stable `code`.",
    )
    .setVersion('1')
    .setLicense('MIT', 'https://opensource.org/license/mit')
    .addBearerAuth()
    .addGlobalResponse({
      status: 'default',
      description: 'Any error',
      content: {
        'application/problem+json': { schema: { $ref: getSchemaPath(ProblemDto) } },
      },
    })
    .build();
  return SwaggerModule.createDocument(app, config, {
    extraModels: [ProblemDto],
    // Short, stable names for generated clients: "products_list" instead of "ProductsController_list".
    operationIdFactory: (controller, method) =>
      `${controller.replace(/Controller$/, '').toLowerCase()}_${method}`,
  });
}

export function mountDocs(app: INestApplication): void {
  SwaggerModule.setup('docs', app, () => buildOpenApi(app), {
    jsonDocumentUrl: 'docs/openapi.json',
  });
}

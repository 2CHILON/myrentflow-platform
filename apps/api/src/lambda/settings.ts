import { GetParametersByPathCommand, SSMClient } from '@aws-sdk/client-ssm';

/**
 * Copies the settings from AWS Parameter Store into the environment, where
 * config/env.ts reads them. `/myrentflow/production/MONGODB_URI` becomes
 * `MONGODB_URI`. Passwords are stored encrypted there and opened only here, so
 * they are visible neither in the Lambda console nor in the deployed files.
 *
 * Settings that the function already has win, and without SETTINGS_PATH nothing
 * is fetched.
 */
export async function loadSettings(
  environment: NodeJS.ProcessEnv = process.env,
  client: Pick<SSMClient, 'send'> = new SSMClient({}),
): Promise<void> {
  const Path = environment.SETTINGS_PATH;
  if (!Path) return;

  let NextToken: string | undefined;
  do {
    const page = await client.send(
      new GetParametersByPathCommand({ Path, WithDecryption: true, NextToken }),
    );
    for (const { Name, Value } of page.Parameters ?? []) {
      const name = Name?.split('/').at(-1);
      if (name && Value !== undefined) environment[name] ??= Value;
    }
    NextToken = page.NextToken;
  } while (NextToken);
}

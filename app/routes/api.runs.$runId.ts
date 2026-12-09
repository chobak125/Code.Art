import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { action as codexRunAction, loader as codexRunLoader } from './api.codex.runs.$runId';

export function loader(args: LoaderFunctionArgs) {
  return codexRunLoader(args);
}

export function action(args: ActionFunctionArgs) {
  return codexRunAction(args);
}

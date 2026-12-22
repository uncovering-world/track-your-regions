/**
 * Which model an admin may choose (#2931): one the pricing table names
 * (`isPricedModel`), the models the AI Settings page offers, so the AI spending
 * limit counts every call at its price. The editor's two models are also ones
 * it offers (`requireOfferedModel`), and its web-search model one that can
 * search (`canSearchTheWeb`).
 */

import {
  CV_PIPELINE_IMPLEMENTATIONS, CV_PIPELINE_SETTING, JEV_COMPONENT_RUNS_SETTING, JEV_COMPONENT_RUNS_VALUES,
} from '@tyr/shared/aiSettings';
import { badRequest } from '../../middleware/errorHandler.js';
import { canSearchTheWeb, offeredModelIds } from './openaiShared.js';
import { isRetiredModel } from './modelRetirement.js';
import { isPricedModel } from './pricingService.js';

/** @throws a 400 unless `modelId` is a model the pricing table names. */
export function requirePricedModel(modelId: string): void {
  if (!isPricedModel(modelId)) {
    throw badRequest(`${modelId} has no price, so the AI spending limit could not count its calls. Choose a model from the list.`);
  }
}

/**
 * @throws a 400 unless `modelId` is one the editor offers: a chat model OpenAI
 * lists that has a price. Before the list was read, a priced model.
 */
export function requireOfferedModel(modelId: string): void {
  requirePricedModel(modelId);
  const offered = offeredModelIds();
  if (offered && !offered.includes(modelId)) {
    throw badRequest(`${modelId} is not among the chat models OpenAI lists. Choose a model from the list.`);
  }
}

/** @throws a 400 unless `modelId` is offered and can search the web. */
export function requireWebSearchModel(modelId: string): void {
  requireOfferedModel(modelId);
  if (!canSearchTheWeb(modelId)) {
    throw badRequest(`${modelId} cannot search the web. Choose a model from the list.`);
  }
}

/** @throws a 400 unless `value` is one the setting `key` takes: a priced model OpenAI has not retired, a CV pipeline, or on or off. */
export function requireSettingValue(key: string, value: string): void {
  if (key === JEV_COMPONENT_RUNS_SETTING) {
    if (!(JEV_COMPONENT_RUNS_VALUES as readonly string[]).includes(value)) {
      throw badRequest('Jev reads component candidates and near places by itself on or off.');
    }
    return;
  }
  if (key === CV_PIPELINE_SETTING) {
    if (!(CV_PIPELINE_IMPLEMENTATIONS as readonly string[]).includes(value)) {
      throw badRequest(`The CV pipeline runs in ${CV_PIPELINE_IMPLEMENTATIONS.join(' or ')}.`);
    }
    return;
  }
  requirePricedModel(value);
  if (isRetiredModel(value)) throw badRequest(`OpenAI has retired ${value}. Choose a model from the list.`);
}

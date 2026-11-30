export const getModelFriendlyName = (model) => {
  if (!model) return 'Model';
  const provider = (model.provider || '').toLowerCase();
  const nameLower = (model.name || '').toLowerCase();
  const idLower = (model.id || '').toLowerCase();

  if (provider === 'gemini' || nameLower.includes('gemini') || idLower.includes('gemini')) return 'Gemini';
  if (provider === 'openai' || nameLower.includes('gpt') || idLower.includes('gpt') || nameLower.includes('openai') || idLower.includes('openai')) return 'GPT';
  if (nameLower.includes('llama') || idLower.includes('llama')) return 'Llama';
  if (nameLower.includes('claude') || idLower.includes('claude')) return 'Claude';
  if (nameLower.includes('mistral') || idLower.includes('mistral') || nameLower.includes('mixtral') || idLower.includes('mixtral')) return 'Mistral';
  if (nameLower.includes('phi') || idLower.includes('phi')) return 'Phi';
  if (nameLower.includes('deepseek') || idLower.includes('deepseek')) return 'DeepSeek';
  if (nameLower.includes('gemma') || idLower.includes('gemma')) return 'Gemma';

  const rawWord = model.id.split(':')[0].split('/').pop().split('-')[0];
  return rawWord.charAt(0).toUpperCase() + rawWord.slice(1);
};

export const getModelAlias = (model) => getModelFriendlyName(model).toLowerCase();

export const getModelBubbleClass = (modelId) => {
  if (!modelId) return '';
  const m = modelId.toLowerCase();
  if (m.includes('gpt') || m.includes('openai')) return 'gpt';
  if (m.includes('gemini') || m.includes('google')) return 'gemini';
  if (m.includes('llama') || m.includes('ollama')) return 'llama';
  if (m.includes('simulator') || m.includes('mock')) return 'sim';
  return '';
};

export const sanitizeHost = (host) => {
  if (!host) return '';
  return host.replace(/\/+$/, '');
};

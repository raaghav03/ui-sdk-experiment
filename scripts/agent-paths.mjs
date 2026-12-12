import { agentTools } from '@ui-sdk/react/agent';

const clickable = new Set(['button', 'combobox', 'option', 'tab']);

export function browserPath(page, { afterClick } = {}) {
  const tools = [
    {
      name: 'read_page',
      description: "Read this page's Chromium accessibility tree, including visible text, controls, and node IDs. Each combobox has a label, current value, and expanded state. Options belong to the currently open combobox.",
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    },
    {
      name: 'click',
      description: 'Click one or more visible control node IDs from read_page, in order. Set dropdowns one at a time. Click a closed combobox by itself, read the page, then click the desired option by its node ID. Clicking an expanded combobox closes it without selecting a value. Read the page after choosing to confirm the value before moving to another field.',
      inputSchema: {
        type: 'object',
        properties: { nodeIds: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 8 } },
        required: ['nodeIds'],
        additionalProperties: false,
      },
    },
  ];
  const readTree = async () => (await page.command('Accessibility.getFullAXTree')).nodes.filter((node) => !node.ignored);

  return {
    tools,
    async run(name, input) {
      if (name === 'read_page') {
        return (await readTree()).map((node) => ({
          id: node.nodeId,
          parentId: node.parentId,
          role: node.role?.value,
          name: node.name?.value,
          value: node.value?.value,
          ...Object.fromEntries(node.properties
            ?.filter(({ name }) => ['expanded', 'selected', 'disabled'].includes(name))
            .map(({ name, value }) => [name, value.value]) ?? []),
        }));
      }
      const { nodeIds } = input;
      if (name !== 'click' || !Array.isArray(nodeIds) || nodeIds.length < 1 || nodeIds.length > 8
        || nodeIds.some((id) => typeof id !== 'string')) throw new Error('Expected click with up to eight node IDs.');

      const clicked = [];
      for (const id of nodeIds) {
        const node = (await readTree()).find((entry) => entry.nodeId === id);
        if (!node?.backendDOMNodeId || !clickable.has(node.role?.value)) {
          return { clicked, error: `Node ${id} is no longer a visible control. Read the page again.` };
        }
        const target = { backendNodeId: node.backendDOMNodeId };
        await page.command('DOM.scrollIntoViewIfNeeded', target);
        const { model } = await page.command('DOM.getBoxModel', target);
        const quad = model.border;
        const x = (quad[0] + quad[2] + quad[4] + quad[6]) / 4;
        const y = (quad[1] + quad[3] + quad[5] + quad[7]) / 4;
        await page.command('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
        await page.command('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
        clicked.push(id);
        if (afterClick) await afterClick(node.name?.value || 'control');
      }
      return { clicked };
    },
  };
}

export function sdkPath(page) {
  return {
    tools: agentTools,
    async run(name, input) {
      if (!agentTools.some((tool) => tool.name === name)) throw new Error(`Unknown SDK tool: ${name}`);
      return page.evaluate(`window.flightAgent[${JSON.stringify(name)}](${JSON.stringify(input)})`);
    },
  };
}

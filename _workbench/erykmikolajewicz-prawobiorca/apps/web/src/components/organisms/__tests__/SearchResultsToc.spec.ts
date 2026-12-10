import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import SearchResultsToc from '../SearchResultsToc.vue'
import type { RegulationSearchResult } from '@/utils/searchResults'

function section(id: string, header: string): RegulationSearchResult {
  return { id, header, text: `Tekst ${id}`, elements: [], summary_label: null, summary: null }
}

function mountToc() {
  return mount(SearchResultsToc, {
    props: { results: [section('1', 'Rozdział 1 > Art. 1')] },
    global: { plugins: [ElementPlus] },
    attachTo: document.body,
  })
}

function findLink(wrapper: ReturnType<typeof mountToc>, title: string) {
  return wrapper.findAll('a').find((link) => link.text() === title)!
}

describe('SearchResultsToc', () => {
  it('reports navigation after a section is chosen', () => {
    const wrapper = mountToc()
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })

    findLink(wrapper, 'Art. 1').element.dispatchEvent(click)

    expect(click.defaultPrevented).toBe(true)
    expect(wrapper.emitted('navigate')).toHaveLength(1)
  })

  it('reports navigation after a chapter without its own section is chosen', async () => {
    const wrapper = mountToc()

    await findLink(wrapper, 'Rozdział 1').trigger('click')

    expect(findLink(wrapper, 'Rozdział 1').attributes('href')).toBe('#result-group-0')
    expect(wrapper.emitted('navigate')).toHaveLength(1)
  })
})

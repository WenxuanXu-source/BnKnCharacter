/*
 * Stroke library: taxonomy of printed stroke shapes with real-font exemplars.
 *
 * Every example is [character, strokeIndex] into hanzi-writer-data medians
 * (Make Me a Hanzi, Arphic Public Licence). The editor extracts the fragment
 * from the styleface the user selected, so library strokes follow the active
 * typeface instead of a synthetic sweep.
 *
 * Curated against a 9,574-character median-stroke survey; exemplars are
 * spacious characters whose stroke fragments stay clear of neighbours.
 */
export const STROKE_LIB = {
  mains: ['heng', 'shu', 'pie', 'na', 'dian', 'ti', 'zhe', 'gou'],
  subs: {
    heng: ['h-chang', 'h-zhong', 'h-duan'],
    shu: ['v-chang', 'v-duan'],
    pie: ['p-chang', 'p-duan', 'p-shu', 'p-ping'],
    na: ['n-xie', 'n-ping'],
    dian: ['d-ce', 'd-chang'],
    ti: ['t-ti'],
    zhe: ['z-hengzhe', 'z-shuzhe', 'z-shuti', 'z-piezhe', 'z-hengpie', 'z-fuzhe'],
    gou: ['g-shugou', 'g-hengzhegou', 'g-shuwangou', 'g-xiegou', 'g-wogou', 'g-fuzhegou', 'g-hengxiegou']
  },
  examples: {
    'h-chang': [['一', 0], ['十', 0], ['三', 2]],
    'h-zhong': [['二', 0], ['土', 0], ['三', 1]],
    'h-duan': [['上', 1], ['元', 0], ['比', 0]],
    'v-chang': [['十', 1], ['中', 3], ['干', 2]],
    'v-duan': [['川', 1], ['口', 0], ['王', 2]],
    'p-chang': [['人', 0], ['力', 1], ['夕', 0]],
    'p-duan': [['小', 1], ['六', 2], ['少', 1]],
    'p-shu': [['月', 0], ['儿', 0], ['川', 0]],
    'p-ping': [['千', 0], ['手', 0], ['氏', 0]],
    'n-xie': [['人', 1], ['入', 1], ['又', 1]],
    'n-ping': [['之', 2], ['建', 7], ['道', 11], ['這', 9]],
    'd-ce': [['主', 0], ['立', 0], ['小', 2]],
    'd-chang': [['心', 0], ['必', 0]],
    't-ti': [['打', 2], ['氵', 2], ['孑', 2]],
    'z-hengzhe': [['口', 1], ['中', 1], ['田', 1], ['巴', 0]],
    'z-shuzhe': [['山', 1], ['亡', 2]],
    'z-shuti': [['氏', 1], ['民', 2], ['以', 0], ['比', 1]],
    'z-piezhe': [['幺', 0], ['女', 0], ['幻', 0]],
    'z-hengpie': [['又', 0], ['子', 0], ['夕', 1], ['了', 0]],
    'z-fuzhe': [['建', 6], ['廷', 4], ['延', 4]],
    'g-shugou': [['小', 0], ['子', 1], ['手', 3], ['了', 1]],
    'g-hengzhegou': [['也', 0], ['力', 0], ['月', 1], ['幻', 3], ['刀', 0]],
    'g-shuwangou': [['儿', 1], ['元', 3], ['巴', 3]],
    'g-xiegou': [['戈', 1], ['弋', 1], ['氏', 3]],
    'g-wogou': [['心', 1], ['必', 1], ['志', 4]],
    'g-fuzhegou': [['弓', 2], ['乃', 0], ['弗', 2]],
    'g-hengxiegou': [['飛', 0]]
  }
};

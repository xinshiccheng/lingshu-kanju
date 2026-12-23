// ==Plugin==
// id: kanju
// name: 看剧AI
// version: 1.0.0
// updatedAt: 2026-12-23
// author: lingshu-user
// description: 看剧AI 影视库：聚合电影、剧集、短剧、动漫、综艺与纪录片，支持首页推荐、榜单发现、关键词搜索与多线路在线播放。
// sourceUrl: https://kanju.ai/
// categories: video
// tags: 影视,电影,剧集,短剧,动漫,综艺
// languages: zh-Hans
// contentRating: suggestive
// minRuntimeVersion: 1.7.0
// ==EndPlugin==

/**
 * 看剧AI（kanju.ai）灵枢插件。
 *
 * 站点是 React SPA，页面本身不携带数据，所有内容走同源 /v1 JSON 接口，
 * 并要求每个请求带 HMAC-SHA256 签名（见 signHeaders）。详情页在站点上就是
 * /player/{id} 播放页，因此 ListItem.url 统一指向该页，剧集再按集 token 解析。
 */

const BASE_URL = 'https://kanju.ai'
const SITE_HOST = 'kanju.ai'
const SOURCE_NAME = '看剧AI'
const PAGE_SIZE = 24
const SIGN_KEY = '557d0e4ae929f438da6bd84412374e6086b8af09b3fed54bf22601d5bf8c54a0'
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
const PLACEHOLDER_POSTER = `${BASE_URL}/app-icon-512.png`

const KIND_LABEL = {
  movie: '电影',
  series: '剧集',
  short_drama: '短剧',
  anime: '动漫',
  variety: '综艺',
  documentary: '纪录片',
}

const TRACK_LABEL = {
  main: '正片',
  extras: '预告花絮',
  trailer: '预告花絮',
}

// ===== 基础工具 =====

function cleanText(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim()
}

function isHttpUrl(value) {
  const s = String(value || '').toLowerCase()
  return s.startsWith('http://') || s.startsWith('https://')
}

function absoluteUrl(href) {
  const value = cleanText(href)
  if (!value) return ''
  if (isHttpUrl(value)) return value
  if (value.startsWith('//')) return `https:${value}`
  if (value.startsWith('/')) return `${BASE_URL}${value}`
  return `${BASE_URL}/${value}`
}

function splitPath(path) {
  return String(path || '')
    .split('?')[0]
    .split('#')[0]
    .split('/')
    .filter((seg) => seg.length > 0)
}

function pathOf(url) {
  let s = String(url || '')
  const m = s.match(/^https?:\/\/[^/]+(\/.*)?$/i)
  if (m) s = m[1] || '/'
  const q = s.indexOf('?')
  if (q >= 0) s = s.slice(0, q)
  const h = s.indexOf('#')
  if (h >= 0) s = s.slice(0, h)
  return s || '/'
}

function lastSegment(url) {
  const segs = splitPath(pathOf(url))
  return segs.length ? segs[segs.length - 1] : ''
}

function pageNumber(entry) {
  const page = Number(entry && entry.page)
  return page > 0 ? Math.floor(page) : 1
}

function parseCategory(category) {
  const raw = String(category || '').trim()
  if (!raw) return {}
  if (raw.indexOf('=') < 0) return { category: raw }
  const params = {}
  raw.split('&').forEach((pair) => {
    if (!pair) return
    const idx = pair.indexOf('=')
    if (idx <= 0) return
    let key = pair.slice(0, idx)
    try {
      key = decodeURIComponent(key)
    } catch (e) { /* 保留原文 */ }
    params[key] = pair.slice(idx + 1)
  })
  return params
}

function decodeValue(value) {
  const raw = String(value == null ? '' : value)
  try {
    return decodeURIComponent(raw)
  } catch (e) {
    return raw
  }
}

function buildQuery(params) {
  const parts = []
  Object.keys(params || {}).forEach((key) => {
    const value = params[key]
    if (value === undefined || value === null || value === '') return
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
  })
  return parts.length ? `?${parts.join('&')}` : ''
}

// ===== 请求签名 =====

function randomHex(length) {
  let out = ''
  for (let i = 0; i < length; i += 1) {
    out += $lib.util.randomInt(0, 15).toString(16)
  }
  return out
}

function signHeaders(method, pathWithQuery) {
  const timestamp = String(Date.now())
  const nonce = randomHex(32)
  const message = `${String(method).toUpperCase()}\n${pathWithQuery}\n${timestamp}\n${nonce}`
  const signature = $lib.CryptoJS.HmacSHA256(message, SIGN_KEY).toString($lib.CryptoJS.enc.Hex)
  return {
    'X-AI-Movie-Site-Host': SITE_HOST,
    'x-ai-movie-timestamp': timestamp,
    'x-ai-movie-nonce': nonce,
    'x-ai-movie-signature': signature,
  }
}

async function apiGet(path, params) {
  const search = buildQuery(params)
  const pathWithQuery = `${path}${search}`
  const url = `${BASE_URL}${pathWithQuery}`
  let lastError = null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const headers = Object.assign(
        {
          Accept: 'application/json',
          Referer: `${BASE_URL}/`,
          'User-Agent': USER_AGENT,
          'x-ai-movie-client-name': 'movie-search-frontend',
          'x-ai-movie-client-version': '1.0.0',
          'x-ai-movie-protocol-version': '2026-07-05.library-v2.playback-v1',
        },
        signHeaders('GET', pathWithQuery)
      )
      const res = await $lib.http.get(url, { headers, timeout: 20000, rejectUnauthorized: false })
      if (res.status === 401) {
        throw new Error(`${SOURCE_NAME}：请求签名被站点拒绝（HTTP 401），接口签名规则可能已更新`)
      }
      let json = null
      try {
        json = JSON.parse(res.body)
      } catch (e) {
        json = null
      }
      if (res.status >= 400) {
        const message = json && json.error && json.error.message ? json.error.message : `HTTP ${res.status}`
        throw new Error(`${SOURCE_NAME}：GET ${path} 失败（${message}）`)
      }
      if (!json) throw new Error(`${SOURCE_NAME}：GET ${path} 返回内容无法解析`)
      return json
    } catch (error) {
      lastError = error
      const msg = String((error && error.message) || '')
      if (msg.indexOf('CHALLENGE') >= 0 || msg.indexOf('签名被站点拒绝') >= 0) throw error
    }
  }
  throw lastError || new Error(`${SOURCE_NAME}：GET ${path} 失败`)
}

// ===== 数据映射 =====

function pickPoster(source) {
  const url = absoluteUrl(
    (source && (source.poster_url || source.carousel_url || source.backdrop_url)) || ''
  )
  return url || PLACEHOLDER_POSTER
}

function isSupportedKind(kind) {
  return kind !== 'adult'
}

function toItem(card) {
  if (!card || !card.id || !card.title) return null
  if (!isSupportedKind(card.content_kind)) return null

  const poster = pickPoster(card)
  const genres = Array.isArray(card.genres) ? card.genres.filter((g) => cleanText(g)) : []
  const badges = {}
  const remarks = cleanText(card.remarks)
  if (remarks) badges.topLeft = remarks.length > 12 ? remarks.slice(0, 12) : remarks
  const updatedMs = card.updated_at ? Date.parse(card.updated_at) : NaN
  if (updatedMs && !isNaN(updatedMs)) {
    badges.topRight = { text: { value: updatedMs, format: 'relative' } }
  }
  const playCount = Number(card.playback_count)
  if (playCount > 0) {
    badges.bottomLeft = { text: { value: playCount, format: 'count' }, icon: 'eye' }
  }

  const item = {
    id: String(card.id),
    title: cleanText(card.title),
    coverUrl: poster,
    url: `${BASE_URL}/player/${card.id}`,
    tags: genres.slice(0, 3),
    metadata: {
      catalogId: String(card.id),
      contentKind: card.content_kind || '',
      year: card.year || '',
      area: cleanText(card.area),
      genres: genres.slice(0, 4),
      backdropUrl: absoluteUrl(card.backdrop_url || card.carousel_url || ''),
      poster: poster,
    },
  }
  if (Object.keys(badges).length) item.badges = badges
  return item
}

function mapCards(cards) {
  const items = []
  const seen = {}
  ;(cards || []).forEach((card) => {
    const item = toItem(card)
    if (!item || seen[item.id]) return
    seen[item.id] = true
    items.push(item)
  })
  return items
}

function paginationOf(json, page) {
  const meta = (json && json.pagination) || {}
  const total = Number(meta.total)
  const hasMore = typeof meta.has_more === 'boolean' ? meta.has_more : false
  const result = {
    strategy: 'page',
    hasMore: !!hasMore,
    page,
    pageSize: Number(meta.limit) || PAGE_SIZE,
  }
  if (total > 0) result.total = total
  return result
}

// ===== 列表查询 =====

const CATALOG_KEYS = [
  'kind',
  'genre',
  'area',
  'language',
  'year',
  'sort',
  'window',
  'hot_list_key',
  'q',
  'playable',
]

function catalogParamsFromCategory(category, page) {
  const raw = parseCategory(category)
  const params = { page: String(page), limit: String(PAGE_SIZE) }
  CATALOG_KEYS.forEach((key) => {
    if (raw[key] !== undefined && raw[key] !== '') params[key] = decodeValue(raw[key])
  })
  if (params.q) params.intent = 'catalog_search'
  else if (!params.hot_list_key) params.intent = 'latest_catalog'
  if (!params.sort && !params.hot_list_key && !params.q) {
    params.sort = 'trending'
    params.window = 'day'
  }
  return params
}

async function fetchCatalog(category, page) {
  const params = catalogParamsFromCategory(category, page)
  const json = await apiGet('/v1/browse/catalog', params)
  const items = mapCards(json.cards)
  const result = { items }
  if (!items.length) {
    result.pagination = { strategy: 'page', hasMore: false, page, pageSize: PAGE_SIZE }
    return result
  }
  result.pagination = paginationOf(json, page)
  result.pagination.hasMore = !!result.pagination.hasMore
  return result
}

// ===== 搜索 =====

async function searchCatalog(query, page, category) {
  const raw = parseCategory(category)
  const params = {
    q: query,
    intent: 'catalog_search',
    page: String(page),
    limit: String(PAGE_SIZE),
  }
  if (raw.kind) params.kind = decodeValue(raw.kind)
  const json = await apiGet('/v1/browse/catalog', params)
  const items = mapCards(json.cards)
  const result = { items }
  if (!items.length) {
    result.pagination = { strategy: 'page', hasMore: false, page, pageSize: PAGE_SIZE }
    return result
  }
  result.pagination = paginationOf(json, page)
  result.pagination.hasMore = !!result.pagination.hasMore
  return result
}

// ===== 详情 =====

function trackLineName(track, totalLines) {
  if (totalLines <= 1) {
    return track === 'main' || !track ? '在线播放' : TRACK_LABEL[track] || '在线播放'
  }
  return TRACK_LABEL[track] || track || '在线播放'
}

function buildEpisodeLines(detail, poster) {
  const episodes = Array.isArray(detail.episodes) ? detail.episodes : []
  const groups = {}
  const order = []
  episodes.forEach((ep) => {
    if (!ep || !ep.token) return
    const track = ep.episode_track || 'main'
    if (!groups[track]) {
      groups[track] = []
      order.push(track)
    }
    groups[track].push(ep)
  })

  const lines = order.map((track) => ({
    name: trackLineName(track, order.length),
    episodes: groups[track].map((ep) => {
      const playUrl = `${BASE_URL}/player/${ep.token}`
      return {
        title: cleanText(ep.title) || `第${ep.number || 1}集`,
        url: playUrl,
        target: { action: 'play', url: playUrl },
        metadata: { episodeToken: String(ep.token), poster },
      }
    }),
  }))

  if (!lines.length) {
    const playUrl = `${BASE_URL}/player/${detail.id}`
    lines.push({
      name: '在线播放',
      episodes: [
        {
          title: '播放',
          url: playUrl,
          target: { action: 'play', url: playUrl },
          metadata: { episodeToken: String(detail.id), poster },
        },
      ],
    })
  }
  return lines
}

function buildInfoGroups(detail) {
  const groups = []
  const genres = Array.isArray(detail.genres) ? detail.genres.filter((g) => cleanText(g)) : []
  if (genres.length) {
    groups.push({
      name: '类型',
      content: genres.slice(0, 8).map((genre) => ({
        name: cleanText(genre),
        url: BASE_URL + '/',
        target: {
          action: 'list',
          url: BASE_URL + '/',
          category: `genre=${encodeURIComponent(genre)}`,
          channel: 'browse',
        },
      })),
    })
  }
  const area = cleanText(detail.area)
  if (area) {
    groups.push({
      name: '地区',
      content: [
        {
          name: area,
          url: BASE_URL + '/',
          target: {
            action: 'list',
            url: BASE_URL + '/',
            category: `area=${encodeURIComponent(area)}`,
            channel: 'browse',
          },
        },
      ],
    })
  }
  if (detail.year) {
    groups.push({
      name: '年份',
      content: [
        {
          name: String(detail.year),
          url: BASE_URL + '/',
          target: {
            action: 'list',
            url: BASE_URL + '/',
            category: `year=${encodeURIComponent(String(detail.year))}`,
            channel: 'browse',
          },
        },
      ],
    })
  }
  const actors = Array.isArray(detail.actors) ? detail.actors.filter((a) => cleanText(a)) : []
  if (actors.length) {
    groups.push({
      name: '主演',
      content: actors.slice(0, 12).map((actor) => ({
        name: cleanText(actor),
        url: BASE_URL + '/',
        target: { action: 'search', query: cleanText(actor) },
      })),
    })
  }
  const directors = Array.isArray(detail.directors) ? detail.directors.filter((d) => cleanText(d)) : []
  if (directors.length) {
    groups.push({
      name: '导演',
      content: directors.slice(0, 6).map((director) => ({
        name: cleanText(director),
        url: BASE_URL + '/',
        target: { action: 'search', query: cleanText(director) },
      })),
    })
  }
  return groups
}

async function fetchDetailImpl(id) {
  const detail = await apiGet(`/v1/catalog/${encodeURIComponent(id)}`)
  const poster = pickPoster(detail)
  const blocks = []

  const description = cleanText(detail.description)
  if (description) blocks.push({ type: 'text', title: '简介', content: description })

  const infoGroups = buildInfoGroups(detail)
  if (infoGroups.length) {
    blocks.push({ type: 'divider' })
    blocks.push({ type: 'tagGroups', title: '影片信息', groups: infoGroups })
  }

  blocks.push({ type: 'divider' })
  blocks.push({ type: 'episodes', lines: buildEpisodeLines(detail, poster), poster })

  const variants = Array.isArray(detail.variants) ? detail.variants : []
  const others = variants.filter((v) => v && v.id && v.id !== detail.id)
  if (others.length) {
    blocks.push({
      type: 'recommendations',
      title: '其他季 / 版本',
      style: 'rail',
      content: others.slice(0, 20).map((v) => ({
        title: cleanText(v.title) || cleanText(v.season_label) || '其他版本',
        url: `${BASE_URL}/player/${v.id}`,
        coverUrl: poster,
        metadata: { catalogId: String(v.id) },
      })),
    })
  }

  return {
    title: cleanText(detail.title),
    sourceName: SOURCE_NAME,
    sourceUrl: `${BASE_URL}/player/${detail.id}`,
    coverUrl: poster,
    blocks,
    metadata: {
      catalogId: String(detail.id),
      contentKind: detail.content_kind || '',
      year: detail.year || '',
      area: cleanText(detail.area),
      episodeCount: Number(detail.episode_count) || 0,
      poster,
    },
  }
}

// ===== 播放解析 =====

const NETDISK_PATTERN = /网盘|夸克|百度|阿里|UC|115|迅雷/

// 部分采集源 CDN 校验来源站 Referer（1080zyk 只认 yzzy.com，实测无 Referer 会 503）
const PROVIDER_REFERER = {
  yyzy1080: 'https://www.yzzy.com/',
}

function pickPlayLine(lineOptions) {
  const candidates = (lineOptions || [])
    .filter((line) => {
      if (!line || !line.url) return false
      const url = String(line.url)
      if (!isHttpUrl(url)) return false
      if (line.url_kind !== 'm3u8') return false
      if (NETDISK_PATTERN.test(String(line.label || line.display_label || ''))) return false
      if (/v\.qq\.com|iqiyi\.com|youku\.com|mgtv\.com/i.test(url)) return false
      return /\.m3u8(\?|$)/i.test(url)
    })
    .map((line) => {
      const weight = Number(line.preference_weight) || 0
      // 站点偏好权重优先（它自己的线路排序），resolved 仅作同级时的加分
      const score = weight * 10 + (line.resolved ? 1 : 0)
      return {
        line,
        referer: PROVIDER_REFERER[String(line.provider_id || '')] || '',
        score,
      }
    })
    .sort((a, b) => b.score - a.score)

  return candidates.length ? candidates[0] : null
}

// ===== 插件导出 =====

module.exports = {
  id: 'kanju',
  name: '看剧AI',

  async fetchList(entry) {
    const page = pageNumber(entry)
    return fetchCatalog((entry && entry.category) || '', page)
  },

  async search(entry) {
    const query = cleanText(entry && entry.query)
    const page = pageNumber(entry)
    if (!query) return { items: [], pagination: { strategy: 'page', hasMore: false, page, pageSize: PAGE_SIZE } }
    return searchCatalog(query, page, (entry && entry.category) || '')
  },

  async getExplore(entry) {
    void entry
    const json = await apiGet('/v1/feed/home')
    const sections = []
    ;(json.sections || []).forEach((section, index) => {
      const items = mapCards(section.cards)
      if (!items.length) return
      const result = {
        groupName: cleanText(section.title) || `推荐${index + 1}`,
        style: index === 0 ? 'hero' : 'rail',
        items,
      }
      const browseParams = (section.browse && section.browse.params) || null
      if (browseParams) {
        const category = Object.keys(browseParams)
          .filter((key) => key !== 'page' && key !== 'limit' && key !== 'include_unavailable')
          .map((key) => `${key}=${encodeURIComponent(String(browseParams[key]))}`)
          .join('&')
        if (category) {
          result.viewMore = {
            action: 'list',
            url: `${BASE_URL}/`,
            category,
            channel: 'browse',
          }
        }
      }
      sections.push(result)
    })
    return sections
  },

  async getCategories() {
    return [
      {
        name: '类型',
        key: 'kind',
        type: 'select',
        items: [
          { id: 'movie', name: '电影' },
          { id: 'series', name: '剧集' },
          { id: 'short_drama', name: '短剧' },
          { id: 'anime', name: '动漫' },
          { id: 'variety', name: '综艺' },
          { id: 'documentary', name: '纪录片' },
        ],
      },
    ]
  },

  async getListings() {
    const sortFilter = {
      name: '排序',
      key: 'sort',
      type: 'select',
      items: [
        { id: 'updated_desc', name: '最近更新' },
        { id: 'heat_desc', name: '热度' },
        { id: 'year_desc', name: '年份' },
      ],
    }
    return [
      { name: '推荐', kind: 'explore', url: 'home', origin: `${BASE_URL}/` },
      { name: '电影', channel: 'browse', category: 'kind=movie', filters: [sortFilter] },
      { name: '剧集', channel: 'browse', category: 'kind=series', filters: [sortFilter] },
      { name: '短剧', channel: 'browse', category: 'kind=short_drama', filters: [sortFilter] },
      { name: '动漫', channel: 'browse', category: 'kind=anime', filters: [sortFilter] },
      { name: '综艺', channel: 'browse', category: 'kind=variety', filters: [sortFilter] },
      { name: '纪录片', channel: 'browse', category: 'kind=documentary', filters: [sortFilter] },
      { name: '热播榜', channel: 'browse', category: 'sort=trending&window=day', origin: `${BASE_URL}/` },
      { name: '高分电影', channel: 'browse', category: 'hot_list_key=movie_high_score' },
      { name: '韩剧在追', channel: 'browse', category: 'hot_list_key=tv_korean' },
    ]
  },

  async fetchDetail(entry) {
    const url = String((entry && entry.url) || '')
    const origin = entry && entry.origin
    let id = ''
    if (origin && origin.value && origin.value.metadata && origin.value.metadata.catalogId) {
      id = String(origin.value.metadata.catalogId)
    }
    if (!id) id = lastSegment(url)
    if (!id) throw new Error(`${SOURCE_NAME}：无法从地址中识别影片 ID（${url}）`)
    return fetchDetailImpl(id)
  },

  async fetchPlayUrl(entry) {
    const url = String((entry && entry.url) || '')
    const origin = entry && entry.origin
    let token = ''
    if (origin && origin.value && origin.value.metadata && origin.value.metadata.episodeToken) {
      token = String(origin.value.metadata.episodeToken)
    }
    if (!token) token = lastSegment(url)
    if (!token) throw new Error(`${SOURCE_NAME}：无法从播放页地址识别剧集（${url}）`)

    const playback = await apiGet(`/v1/playback/episodes/${encodeURIComponent(token)}`)
    const picked = pickPlayLine(playback.line_options)
    if (!picked) {
      const title =
        (playback.current_episode &&
          (playback.current_episode.display_name || playback.current_episode.episode_key)) ||
        '该集'
      throw new Error(
        `${SOURCE_NAME}：${title}暂无可用的直连线路，请打开 ${BASE_URL}/player/${token} 在站点内观看`
      )
    }

    const result = {
      url: String(picked.line.url),
      platform: cleanText(picked.line.provider_name || picked.line.label || '') || SOURCE_NAME,
    }
    if (picked.referer) result.referer = picked.referer
    const originPoster =
      origin && origin.value && origin.value.metadata && origin.value.metadata.poster
    if (originPoster) result.poster = String(originPoster)
    return result
  },
}

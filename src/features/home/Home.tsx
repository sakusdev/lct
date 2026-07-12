import {
  ArrowRight,
  AudioLines,
  Boxes,
  Check,
  Clapperboard,
  CloudOff,
  FileArchive,
  Image,
  Layers3,
  LockKeyhole,
  MousePointer2,
  PackageCheck,
  SlidersHorizontal,
  Sparkles,
  WandSparkles,
} from 'lucide-react'
import { FileDrop } from '../../components/FileDrop'
import type { Workspace } from '../../types'
import { fileKind } from '../../utils/format'

interface HomeProps {
  onNavigate: (workspace: Workspace, files?: File[]) => void
}

export function Home({ onNavigate }: HomeProps) {
  const receive = (files: File[]) => {
    const kinds = new Set(files.map(fileKind))
    if (kinds.size === 1 && kinds.has('image')) onNavigate('image', files)
    else if (kinds.size === 1 && kinds.has('audio')) onNavigate('audio', files.slice(0, 2))
    else if (kinds.size === 1 && kinds.has('video')) onNavigate('video', files.slice(0, 1))
    else if (kinds.size === 1 && kinds.has('model')) onNavigate('model', files)
    else onNavigate('package', files)
  }

  return (
    <main>
      <section className="hero page-width">
        <div className="hero__glow hero__glow--one" />
        <div className="hero__glow hero__glow--two" />
        <div className="hero__copy">
          <span className="eyebrow"><Sparkles /> CREATOR&apos;S UTILITY BELT</span>
          <h1>素材を入れる。<br /><em>完成した形</em>で取り出す。</h1>
          <p>画像の軽量化から音声編集、配布ZIPまで。ファイルを外へ送らず、ブラウザの中だけで仕上げます。</p>
          <div className="hero__badges">
            <span><LockKeyhole /> アカウント不要</span>
            <span><CloudOff /> アップロードなし</span>
            <span><WandSparkles /> すぐ使える</span>
          </div>
        </div>
        <div className="hero__drop">
          <FileDrop onFiles={receive} title="ファイルをドロップして開始" description="画像・音声・フォルダ・ZIPに対応" />
          <p><LockKeyhole /> ファイルはこの端末から出ません</p>
        </div>
      </section>

      <section className="tool-section page-width" aria-labelledby="tools-title">
        <div className="section-heading">
          <div><span className="eyebrow">QUICK START</span><h2 id="tools-title">やりたいことから選ぶ</h2></div>
          <p>専門用語を知らなくても、目的に合った設定から始められます。</p>
        </div>
        <div className="tool-grid">
          <button className="tool-card tool-card--image" onClick={() => onNavigate('image')}>
            <span className="tool-card__number">01</span>
            <span className="tool-card__icon"><Image /></span>
            <span className="tool-card__body">
              <strong>画像を整える</strong>
              <small>IMAGE STUDIO</small>
              <span>一括リサイズ・圧縮・形式変換・メタデータ削除</span>
            </span>
            <span className="tool-card__arrow"><ArrowRight /></span>
          </button>
          <button className="tool-card tool-card--audio" onClick={() => onNavigate('audio')}>
            <span className="tool-card__number">02</span>
            <span className="tool-card__icon"><AudioLines /></span>
            <span className="tool-card__body">
              <strong>音声を編集する</strong>
              <small>AUDIO EDITOR</small>
              <span>波形を見ながらカット・整音・無音削除・書き出し</span>
            </span>
            <span className="tool-card__arrow"><ArrowRight /></span>
          </button>
          <button className="tool-card tool-card--video" onClick={() => onNavigate('video')}>
            <span className="tool-card__number">03</span>
            <span className="tool-card__icon"><Clapperboard /></span>
            <span className="tool-card__body">
              <strong>動画を整える</strong>
              <small>VIDEO STUDIO</small>
              <span>切り出し・圧縮・解像度変更・回転・音声抽出</span>
            </span>
            <span className="tool-card__arrow"><ArrowRight /></span>
          </button>
          <button className="tool-card tool-card--model" onClick={() => onNavigate('model')}>
            <span className="tool-card__number">04</span>
            <span className="tool-card__icon"><Boxes /></span>
            <span className="tool-card__body">
              <strong>3Dモデルを確認</strong>
              <small>3D INSPECTOR</small>
              <span>プレビュー・構造検査・軽量化・GLB書き出し</span>
            </span>
            <span className="tool-card__arrow"><ArrowRight /></span>
          </button>
          <button className="tool-card tool-card--package" onClick={() => onNavigate('package')}>
            <span className="tool-card__number">05</span>
            <span className="tool-card__icon"><PackageCheck /></span>
            <span className="tool-card__body">
              <strong>配布用にまとめる</strong>
              <small>PACKAGE BUILDER</small>
              <span>リネーム・不要物チェック・README・チェックサム・ZIP</span>
            </span>
            <span className="tool-card__arrow"><ArrowRight /></span>
          </button>
        </div>
      </section>

      <section className="flow-section">
        <div className="page-width">
          <div className="section-heading section-heading--light">
            <div><span className="eyebrow">ONE SIMPLE FLOW</span><h2>迷わず、3ステップ。</h2></div>
            <p>元ファイルは変更しないので、何度でも安心して試せます。</p>
          </div>
          <div className="flow-grid">
            <div><span><MousePointer2 /></span><small>STEP 01</small><strong>素材を入れる</strong><p>種類を自動で判定し、使える処理を提案します。</p></div>
            <div><span><SlidersHorizontal /></span><small>STEP 02</small><strong>目的を選ぶ</strong><p>プリセットから開始。必要なら詳細値も調整できます。</p></div>
            <div><span><FileArchive /></span><small>STEP 03</small><strong>完成形で保存</strong><p>結果を確認して、個別またはZIPで保存します。</p></div>
          </div>
        </div>
      </section>

      <section className="privacy-section page-width">
        <div className="privacy-card">
          <div className="privacy-card__icon"><LockKeyhole /></div>
          <div><span className="eyebrow">PRIVACY BY DESIGN</span><h2>あなたの作品は、あなたの端末だけに。</h2><p>処理はブラウザ内で完結します。未公開作品や仕事の素材も、サーバーへアップロードせず扱えます。</p></div>
          <ul>
            <li><Check /> ファイル送信なし</li>
            <li><Check /> ログインなし</li>
            <li><Check /> 元データを変更しない</li>
            <li><Check /> オフライン利用に対応</li>
          </ul>
        </div>
        <div className="future-strip">
          <span><Layers3 /> Image · Audio · Video · 3D · Package</span>
          <span>Local Creator Toolkit · v0.2</span>
        </div>
      </section>
    </main>
  )
}

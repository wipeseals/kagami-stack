# ぺったん！かがみもち

お正月向けのブラウザゲーム。臼と杵で餅をつき、ついた餅を三方に積み上げて得点を競う。

## 公開のしかた (GitHub Pages)

1. この zip の中身を、新しいリポジトリの一番上にそのまま置いて push する。
2. リポジトリの Settings → Pages で、Source を「Deploy from a branch」、Branch を置いたブランチの `/ (root)` にする。
3. 表示された URL を開く。

`docs/` に置く場合は、Branch のフォルダを `/docs` にする。
`.nojekyll` は GitHub Pages に Jekyll の変換をさせないための空ファイルなので、消さずに置く。

## 手元で遊ぶ

ES モジュールを読み込むため、ファイルを直接開くのではなく、静的なサーバ経由で開く。

```sh
python3 -m http.server 8000
# http://localhost:8000/ を開く
```

## 中身

| ファイル | 内容 |
| --- | --- |
| `index.html`, `styles/` | 画面 |
| `src/` | ゲーム本体 |
| `vendor/three/` | three.js 0.188.0 (MIT) |
| `fonts/` | 使う文字だけに絞ったフォントとライセンス文 |

外部のサーバとは通信しない。音と声はすべてブラウザの中で合成する。
SNS への投稿は、結果画面で作った画像を保存して自分で投稿する。

## ライセンス

- three.js: MIT License (`vendor/three/LICENSE.txt`)
- Dela Gothic One: SIL Open Font License 1.1 (`fonts/OFL-DelaGothicOne.txt`)
- Zen Maru Gothic: SIL Open Font License 1.1 (`fonts/OFL-ZenMaruGothic.txt`)
- Yuji Boku: SIL Open Font License 1.1 (`fonts/OFL-YujiBoku.txt`)

フォントは元のファイルから使う文字だけを取り出したもの。取得元はゲーム内の「クレジット」にも書いてある。

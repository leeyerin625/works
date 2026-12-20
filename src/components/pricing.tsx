/** 가격표 하나: 넓으면 등급 비교 표, 좁으면 등급 버튼으로 한 등급씩 (칸 폭 기준, main.css의 .ptab) */
import { useState } from 'preact/hooks';
import { useSite } from '../app/ctx';
import type { PackageItem, PackageRow, PackageTier } from '../shared/types';
import { hasDescRow, hasDetail, isChecked, recommendedIndex, visibleRows } from '../shared/pricing';
import { packageSamples } from '../shared/select';
import { Btn, Img } from './ui';
import { Icon } from './Icon';

const has = (v: string | undefined) => !!v && v.trim() !== '';

function Value({ row, col }: { row: PackageRow; col: PackageTier }) {
  if (row.type === 'text') return <span class="ptab__v">{row.cells[col.id] ?? ''}</span>;
  return isChecked(row.cells[col.id]) ? (
    <>
      <Icon name="check" size={20} stroke={2.4} class="ptab__yes" />
      <span class="sr">있음</span>
    </>
  ) : (
    <>
      <span class="ptab__no" aria-hidden="true">
        —
      </span>
      <span class="sr">없음</span>
    </>
  );
}

function Desc({ col }: { col: PackageTier }) {
  return (
    <>
      {has(col.headline) && <strong>{col.headline}</strong>}
      {has(col.desc) && <span class="ptab__d">{col.desc}</span>}
    </>
  );
}

function Head({ col, rec }: { col: PackageTier; rec?: boolean }) {
  return (
    <>
      {rec && <span class="ptab__rec">추천</span>}
      <span class="ptab__n">{col.name}</span>
      {has(col.price) && <strong class="ptab__p">{col.price}</strong>}
      {has(col.note) && <span class="ptab__note">{col.note}</span>}
    </>
  );
}

export function PricingTable({ item, onBuy, onDetail, head = true }: { item: PackageItem; onBuy: (tier: PackageTier | null) => void; onDetail?: () => void; head?: boolean }) {
  const { edit, data } = useSite();
  const recIdx = recommendedIndex(item);
  const [sel, setSel] = useState(recIdx);
  const cols = item.tiers;
  const cur = cols[sel] ?? cols[recIdx] ?? cols[0];
  const recId = cols[recIdx]?.recommended ? cols[recIdx].id : '';
  const rows = visibleRows(item);
  const desc = hasDescRow(item);
  const buy = (col: PackageTier | null) =>
    item.applyOpen ? (
      <Btn class="ptab__buy" onClick={() => onBuy(col)}>
        {col ? item.buttonLabel : '신청하기'}
      </Btn>
    ) : (
      <Btn class="ptab__buy" disabled>
        지금은 신청을 받지 않아요
      </Btn>
    );

  return (
    <section class="ptab">
      {head && (
        <div class="ptab__h">
          {item.avatar && (
            <span class="ptab__av">
              <Img media={item.avatar} alt="" />
            </span>
          )}
          <div class="ptab__ht">
            <h3 class="ptab__t">{item.name}</h3>
            {has(item.summary) && <p class="ptab__s">{item.summary}</p>}
          </div>
          {/* 작품에서 이 메뉴를 고른 샘플도 '자세히 보기' 창에 보인다 */}
          {onDetail && (hasDetail(item) || packageSamples(data.lists, item.id).length > 0) && (
            <button type="button" class="ptab__more" aria-label={`${item.name} 자세히 보기`} onClick={onDetail}>
              자세히 보기
            </button>
          )}
        </div>
      )}
      {!cur && (
        <div class="ptab__solo">
          {edit && <p class="ptab__hint">등급을 넣어 주세요</p>}
          {buy(null)}
        </div>
      )}
      {cur && (
        <>
          <div class="ptab__wide">
            <table class="ptab__tbl">
              <thead>
                <tr>
                  <td class="ptab__corner" />
                  {cols.map((c) => (
                    <th scope="col" class={`ptab__head${c.id === recId ? ' ptab__head--rec' : ''}`}>
                      <Head col={c} rec={c.id === recId} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {desc && (
                  <tr class="ptab__row ptab__row--desc">
                    <th scope="row">{item.descLabel}</th>
                    {cols.map((c) => (
                      <td>
                        <Desc col={c} />
                      </td>
                    ))}
                  </tr>
                )}
                {rows.map((r) => (
                  <tr class={`ptab__row ptab__row--${r.type}`}>
                    <th scope="row">{r.label}</th>
                    {cols.map((c) => (
                      <td>
                        <Value row={r} col={c} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td />
                  {cols.map((c) => (
                    <td>{buy(c)}</td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>
          <div class="ptab__narrow">
            {cols.length > 1 && (
              <div class="ptab__tabs" role="tablist" aria-label="등급 고르기">
                {cols.map((c) => (
                  <button type="button" role="tab" aria-selected={c === cur} class={`ptab__tab${c === cur ? ' ptab__tab--on' : ''}`} onClick={() => setSel(cols.indexOf(c))}>
                    {c.name}
                  </button>
                ))}
              </div>
            )}
            <div class="ptab__card" role={cols.length > 1 ? 'tabpanel' : undefined}>
              <div class="ptab__ch">
                <Head col={cur} rec={cur.id === recId} />
              </div>
              {(has(cur.headline) || has(cur.desc)) && (
                <div class="ptab__cd">
                  <Desc col={cur} />
                </div>
              )}
              <dl class="ptab__dl">
                {rows
                  .filter((r) => r.type === 'check' || has(r.cells[cur.id]))
                  .map((r) => (
                    <div>
                      <dt>{r.label}</dt>
                      <dd>
                        <Value row={r} col={cur} />
                      </dd>
                    </div>
                  ))}
              </dl>
              {buy(cur)}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

import type { Block } from '../shared/types';
import { Hero } from './Hero';
import { Banner, Contact, PageTitle, Shortcuts, TextImage } from './basic';
import { Cards, Career, Circles, Posts, Presets, Pricing } from './lists';
import { Reviews } from '../components/reviews';
import { blockAnchor } from '../shared/href';

export function BlockView({ block }: { block: Block }) {
  let inner;
  switch (block.type) {
    case 'hero':
      inner = <Hero block={block} />;
      break;
    case 'pageTitle':
      inner = <PageTitle block={block} />;
      break;
    case 'banner':
      inner = <Banner block={block} />;
      break;
    case 'textImage':
      inner = <TextImage block={block} />;
      break;
    case 'cards':
      inner = <Cards block={block} />;
      break;
    case 'presets':
      inner = <Presets block={block} />;
      break;
    case 'circles':
      inner = <Circles block={block} />;
      break;
    case 'posts':
      inner = <Posts block={block} />;
      break;
    case 'career':
      inner = <Career block={block} />;
      break;
    case 'shortcuts':
      inner = <Shortcuts block={block} />;
      break;
    case 'contact':
      inner = <Contact block={block} />;
      break;
    case 'pricing':
      inner = <Pricing block={block} />;
      break;
    case 'reviews':
      inner = <Reviews block={block} />;
      break;
    default:
      return null;
  }
  return (
    <div class={`blk blk--${block.type}`} id={blockAnchor(block.id)} data-block={block.id}>
      {inner}
    </div>
  );
}

/** 편집기 화면 시작점 (editor.html). /?embed=phone 이면 휴대폰 미리 보기 안쪽 */
import { render } from 'preact';
import '../styles/main.css';
import './editor.css';
import { EditorApp } from './EditorApp';
import { EmbedApp } from './PhoneView';

const root = document.getElementById('app')!;
const embed = new URLSearchParams(location.search).get('embed') === 'phone';

if (embed) {
  render(<EmbedApp />, root);
} else {
  document.documentElement.classList.add('editor');
  render(<EditorApp />, root);
}

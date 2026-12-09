import katex from 'katex';
import 'katex/dist/katex.min.css';
export function renderMath(element: HTMLElement, expression: string, displayMode=true) {
  katex.render(expression, element, {displayMode, output:'htmlAndMathml', throwOnError:true, trust:false, strict:'error'});
}
export function installMath() {
  document.querySelectorAll<HTMLElement>('[data-portfolio-formula]:not([data-portfolio-formula-ready])').forEach(element=>{
    renderMath(element,element.dataset.portfolioFormula!,!element.classList.contains('math-inline'));
    element.dataset.portfolioFormulaReady='true';
  });
}

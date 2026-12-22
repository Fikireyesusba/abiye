/** Same soft app background and floating cards as the customer account screens (and the courier / Business apps). */
export default function CartLayout({ children }: { children: React.ReactNode }) {
  return <div className="app-surface flex flex-1 flex-col">{children}</div>;
}

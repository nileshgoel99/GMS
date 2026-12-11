import { useCallback } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import IndentViewModal from '../components/indents/IndentViewModal';

export default function IndentViewPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const close = useCallback(() => navigate('/indents'), [navigate]);
  return <IndentViewModal open indentId={id} onClose={close} page />;
}

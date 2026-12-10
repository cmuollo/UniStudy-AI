import { useState, useEffect } from 'react';
import { useApp } from '../../../context/AppContext';
import { saveManualCard, deleteManualCard } from '../../../db/db';
import { Flashcard } from '../../../types';

export const useCardEditor = () => {
  const { activeMaterial, refreshMaterials } = useApp();

  const [cards, setCards] = useState<Flashcard[]>([]);
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);

  const [editFront, setEditFront] = useState('');
  const [editBack, setEditBack] = useState('');
  const [editConceptId, setEditConceptId] = useState('');

  const [isAdding, setIsAdding] = useState(false);
  const [newFront, setNewFront] = useState('');
  const [newBack, setNewBack] = useState('');
  const [newConceptId, setNewConceptId] = useState('');

  useEffect(() => {
    if (activeMaterial) {
      setCards(activeMaterial.flashcards);
      if (activeMaterial.concepts.length > 0) {
        setNewConceptId(activeMaterial.concepts[0].id);
      } else {
        setNewConceptId('c_custom');
      }
    }
  }, [activeMaterial]);

  const toggleExpandCard = (cardId: string) => {
    if (expandedCardId === cardId) {
      setExpandedCardId(null);
    } else {
      const card = cards.find((c) => c.id === cardId);
      if (card) {
        setEditFront(card.front);
        setEditBack(card.back);
        setEditConceptId(card.concept_id || 'c_custom');
        setExpandedCardId(cardId);
      }
    }
  };

  const handleSaveEdit = async (cardId: string): Promise<boolean> => {
    if (!activeMaterial || !editFront.trim() || !editBack.trim()) return false;
    const card = cards.find((c) => c.id === cardId);
    if (!card) return false;

    const updatedCard: Flashcard = {
      ...card,
      front: editFront.trim(),
      back: editBack.trim(),
      concept_id: editConceptId,
    };

    try {
      await saveManualCard(activeMaterial.id, updatedCard);
      await refreshMaterials();
      setExpandedCardId(null);
      return true;
    } catch (err) {
      console.error('Errore salvataggio scheda:', err);
      return false;
    }
  };

  const handleDeleteCard = async (cardId: string): Promise<boolean> => {
    if (!activeMaterial) return false;
    if (!window.confirm('Vuoi eliminare definitivamente questa scheda?')) return false;

    try {
      await deleteManualCard(activeMaterial.id, cardId);
      await refreshMaterials();
      if (expandedCardId === cardId) {
        setExpandedCardId(null);
      }
      return true;
    } catch (err) {
      console.error('Errore eliminazione scheda:', err);
      return false;
    }
  };

  const handleCreateCard = async (): Promise<boolean> => {
    if (!activeMaterial || !newFront.trim() || !newBack.trim()) return false;

    const newCard: Flashcard = {
      id: `fc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      front: newFront.trim(),
      back: newBack.trim(),
      concept_id: newConceptId,
      difficulty: null,
    };

    try {
      await saveManualCard(activeMaterial.id, newCard);
      await refreshMaterials();
      setNewFront('');
      setNewBack('');
      if (activeMaterial.concepts.length > 0) {
        setNewConceptId(activeMaterial.concepts[0].id);
      } else {
        setNewConceptId('c_custom');
      }
      setIsAdding(false);
      return true;
    } catch (err) {
      console.error('Errore creazione scheda:', err);
      return false;
    }
  };

  const toggleAdding = () => {
    setIsAdding(!isAdding);
    if (activeMaterial && activeMaterial.concepts.length > 0) {
      setNewConceptId(activeMaterial.concepts[0].id);
    } else {
      setNewConceptId('c_custom');
    }
  };

  return {
    activeMaterial,
    cards,
    expandedCardId,
    editFront,
    setEditFront,
    editBack,
    setEditBack,
    editConceptId,
    setEditConceptId,
    isAdding,
    setIsAdding,
    newFront,
    setNewFront,
    newBack,
    setNewBack,
    newConceptId,
    setNewConceptId,
    toggleExpandCard,
    handleSaveEdit,
    handleDeleteCard,
    handleCreateCard,
    toggleAdding,
  };
};

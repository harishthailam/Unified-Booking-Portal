import './App.css';
import Navbar from './components/Navbar';
import LandingPage from './pages/LandingPage';
import Authenticate from './pages/Authenticate';
import Bookings from './pages/Bookings';
import Admin from './pages/Admin';
import AllUsers from './pages/AllUsers';
import AllBookings from './pages/AllBookings';
import AllTrains from './pages/AllTrains';
import AllMetro from './pages/allMetro';
import NewTrain from './pages/NewTrain';
import NewMetro from './pages/newMetro';
import { Routes, Route } from 'react-router-dom';
import LoginProtector from './RouteProtectors/LoginProtector';
import AuthProtector from './RouteProtectors/AuthProtector';
import BookTrain from './pages/BookTrain';
import EditTrain from './pages/EditTrain';
import EditMetro from './pages/EditMetro';
import BookMetro from './pages/bookmetro';
import LiveTrack from './pages/LiveTrack';
import { NotFound } from './components/UI';

function App() {
  return (
    <div className="App">
      <Navbar />

      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/track" element={<LiveTrack />} />
        <Route path="/track/:trainNumber" element={<LiveTrack />} />
        <Route
          path="/auth"
          element={
            <LoginProtector>
              <Authenticate />
            </LoginProtector>
          }
        />
        <Route
          path="/book-train/:id"
          element={
            <AuthProtector allowedRoles={['customer', 'admin']}>
              <BookTrain />
            </AuthProtector>
          }
        />
        <Route
          path="/book-metro/:id"
          element={
            <AuthProtector allowedRoles={['customer', 'admin']}>
              <BookMetro />
            </AuthProtector>
          }
        />
        <Route
          path="/bookings"
          element={
            <AuthProtector allowedRoles={['customer', 'admin']}>
              <Bookings />
            </AuthProtector>
          }
        />
        <Route
          path="/admin"
          element={
            <AuthProtector allowedRoles={['admin']}>
              <Admin />
            </AuthProtector>
          }
        />
        <Route
          path="/all-users"
          element={
            <AuthProtector allowedRoles={['admin']}>
              <AllUsers />
            </AuthProtector>
          }
        />
        <Route
          path="/all-bookings"
          element={
            <AuthProtector allowedRoles={['admin']}>
              <AllBookings />
            </AuthProtector>
          }
        />
        <Route
          path="/all-trains"
          element={
            <AuthProtector allowedRoles={['admin']}>
              <AllTrains />
            </AuthProtector>
          }
        />
        <Route
          path="/all-metro"
          element={
            <AuthProtector allowedRoles={['admin']}>
              <AllMetro />
            </AuthProtector>
          }
        />
        <Route
          path="/new-train"
          element={
            <AuthProtector allowedRoles={['admin']}>
              <NewTrain />
            </AuthProtector>
          }
        />
        <Route
          path="/new-metro"
          element={
            <AuthProtector allowedRoles={['admin']}>
              <NewMetro />
            </AuthProtector>
          }
        />
        <Route
          path="/edit-train/:id"
          element={
            <AuthProtector allowedRoles={['admin']}>
              <EditTrain />
            </AuthProtector>
          }
        />
        <Route
          path="/edit-metro/:id"
          element={
            <AuthProtector allowedRoles={['admin']}>
              <EditMetro />
            </AuthProtector>
          }
        />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </div>
  );
}

export default App;
